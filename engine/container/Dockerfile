FROM python:3.12-slim-bookworm

RUN apt-get update \
    && apt-get install --yes --no-install-recommends strace util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir pip==25.3 setuptools==80.9.0 wheel==0.45.1 \
    && useradd --uid 10001 --user-group --no-create-home --home-dir /work/home --shell /usr/sbin/nologin pkg

LABEL org.aegis.sleeper.runner="0.1"
COPY record.py loopback.py /opt/sleeper/
ENTRYPOINT ["/usr/local/bin/python", "-E", "-s", "/opt/sleeper/record.py"]
