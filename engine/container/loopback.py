"""A DNS and TCP simulator that runs only on the runner's isolated loopback."""

from ipaddress import IPv4Address
import re
import selectors
import socket
import struct
from threading import Event, Thread
from time import monotonic


MAX_HOSTS = 128
MAX_CONNECTIONS = 32
MAX_PAYLOAD = 32768
ALIAS_BASE = int(IPv4Address("127.73.0.1"))
DNS_LABEL = re.compile(rb"[A-Za-z0-9_-]{1,63}")


def question(packet):
    if len(packet) < 17 or packet[2] & 0xF8 or packet[4:6] != b"\x00\x01":
        return None
    cursor = 12
    labels = []
    while cursor < len(packet) and packet[cursor]:
        size = packet[cursor]
        cursor += 1
        label = packet[cursor : cursor + size]
        if len(label) != size or not DNS_LABEL.fullmatch(label) or cursor + size > 253:
            return None
        labels.append(label)
        cursor += size
    if not labels or cursor + 5 > len(packet):
        return None
    qtype, qclass = struct.unpack_from("!HH", packet, cursor + 1)
    if qclass != 1:
        return None
    return b".".join(labels).decode("ascii").lower(), qtype, packet[12 : cursor + 5]


def server_name(record):
    """Read the SNI name from a complete first TLS 1.x ClientHello, if present."""
    if len(record) < 44 or record[0] != 22 or record[5] != 1:
        return None
    record_end = 5 + int.from_bytes(record[3:5], "big")
    hello_end = 9 + int.from_bytes(record[6:9], "big")
    if not 44 <= hello_end <= record_end <= len(record):
        return None
    data = record[:hello_end]
    try:
        cursor = 44 + data[43]
        cursor += 2 + struct.unpack_from("!H", data, cursor)[0]
        cursor += 1 + data[cursor]
        end = cursor + 2 + struct.unpack_from("!H", data, cursor)[0]
        cursor += 2
        while cursor + 4 <= min(end, len(data)):
            kind, size = struct.unpack_from("!HH", data, cursor)
            cursor += 4
            if kind == 0 and size >= 5:
                name_type = data[cursor + 2]
                name_length = struct.unpack_from("!H", data, cursor + 3)[0]
                name = data[cursor + 5 : cursor + 5 + name_length]
                if name_type == 0 and len(name) == name_length <= size - 5:
                    if name and len(name) <= 253 and all(DNS_LABEL.fullmatch(label) for label in name.split(b".")):
                        return name.decode("ascii").lower()
                return None
            cursor += size
    except (IndexError, struct.error):
        return None
    return None


class Loopback:
    def __init__(self, markers):
        self.markers = markers
        self.received = set()
        self.names = {}
        self.tls_names = {}
        self.connections = {}
        self.selector = selectors.DefaultSelector()
        self.quit = Event()
        self.thread = Thread(target=self.serve, daemon=True)

    def __enter__(self):
        try:
            self.listen(socket.SOCK_DGRAM, "127.0.0.1", 53, self.dns)
            self.listen(socket.SOCK_STREAM, "0.0.0.0", 80, self.accept)
            self.listen(socket.SOCK_STREAM, "0.0.0.0", 443, self.accept)
        except OSError:
            self.close()
            raise
        self.thread.start()
        return self

    def __exit__(self, *_):
        self.quit.set()
        self.thread.join()
        self.close()

    def close(self):
        for key in list(self.selector.get_map().values()):
            key.fileobj.close()
        self.selector.close()

    def listen(self, kind, address, port, handler):
        listener = socket.socket(socket.AF_INET, kind)
        try:
            listener.setblocking(False)
            listener.bind((address, port))
            if kind == socket.SOCK_STREAM:
                listener.listen(32)
            self.selector.register(listener, selectors.EVENT_READ, handler)
        except OSError:
            listener.close()
            raise

    def serve(self):
        while not self.quit.is_set():
            for key, _ in self.selector.select(0.05):
                try:
                    key.data(key.fileobj)
                except OSError:
                    if key.fileobj in self.connections:
                        self.finish(key.fileobj)
            for conn, (until, _) in list(self.connections.items()):
                if until < monotonic():
                    self.finish(conn)

    def dns(self, listener):
        packet, sender = listener.recvfrom(512)
        parsed = question(packet)
        if parsed is None:
            return
        name, qtype, raw_question = parsed
        if name not in self.names and len(self.names) < MAX_HOSTS:
            self.names[name] = IPv4Address(ALIAS_BASE + len(self.names))
        answer = b""
        if qtype == 1 and name in self.names:
            answer = struct.pack("!HHHIH", 0xC00C, 1, 1, 0, 4) + self.names[name].packed
        header = packet[:2] + struct.pack("!HHHHH", 0x8180, 1, bool(answer), 0, 0)
        listener.sendto(header + raw_question + answer, sender)

    def accept(self, listener):
        conn, _ = listener.accept()
        if len(self.connections) >= MAX_CONNECTIONS:
            conn.close()
            return
        conn.setblocking(False)
        self.connections[conn] = (monotonic() + 2, bytearray())
        self.selector.register(conn, selectors.EVENT_READ, self.receive)

    def receive(self, conn):
        _, payload = self.connections[conn]
        data = conn.recv(min(4096, MAX_PAYLOAD - len(payload)))
        payload.extend(data)
        address, port = conn.getsockname()
        for marker, path in self.markers.items():
            if marker in payload:
                self.received.add(path)
        if port == 443:
            name = server_name(payload)
            if name and len(self.tls_names) < MAX_HOSTS:
                self.tls_names[address] = name
                self.finish(conn)
        elif b"\r\n\r\n" in payload:
            # Respond once the full small HTTP request has arrived, including its body.
            header, _, body = payload.partition(b"\r\n\r\n")
            length = re.search(rb"(?im)^Content-Length:[ \t]*(\d{1,5})[ \t]*\r?$", header)
            if length is None or len(body) >= int(length[1]):
                conn.sendall(b"HTTP/1.0 200 OK\r\nContent-Length: 0\r\n\r\n")
                self.finish(conn)
        if conn in self.connections and (not data or len(payload) == MAX_PAYLOAD):
            self.finish(conn)

    def finish(self, conn):
        self.selector.unregister(conn)
        del self.connections[conn]
        conn.close()

    def observations(self):
        return {
            "dns": {str(address): name for name, address in self.names.items()},
            "tls": self.tls_names,
            "received": sorted(self.received),
        }
