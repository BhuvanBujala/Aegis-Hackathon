FROM node:22-bookworm-slim AS node
RUN npm install --prefix /opt/sleeper-js --ignore-scripts --no-audit --no-fund pnpm@10.11.0 @yarnpkg/cli-dist@4.9.2 \
    && npm install --prefix /opt/sleeper-yarn1 --ignore-scripts --no-audit --no-fund yarn@1.22.22

FROM gradle:8.14.3-jdk21 AS gradle
FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS dotnet
FROM composer:2 AS composer
FROM python:3.12-slim-trixie

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        strace util-linux ca-certificates build-essential cmake pkg-config unzip \
        golang-go cargo rustc openjdk-21-jdk-headless maven ruby ruby-dev php-cli php-zip libicu76 \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir --only-binary=:all: pip==25.3 setuptools==80.9.0 wheel==0.45.1 \
        hatchling==1.28.0 flit-core==3.12.0 poetry-core==2.2.1 setuptools-scm==9.2.2 \
    && useradd --uid 10001 --user-group --no-create-home --home-dir /work/home --shell /usr/sbin/nologin pkg

COPY --from=node /usr/local/bin/node /opt/node/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /opt/node/lib/node_modules/npm
COPY --from=node /opt/sleeper-js /opt/sleeper-js
COPY --from=node /opt/sleeper-yarn1 /opt/sleeper-yarn1
COPY --from=gradle /opt/gradle /opt/gradle
COPY --from=dotnet /usr/share/dotnet /usr/share/dotnet
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /opt/node/bin/npm \
    && ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet \
    && mkdir -p /tmp/sleeper-maven /opt/sleeper-cache/maven \
    && printf '%s\n' '<project><modelVersion>4.0.0</modelVersion><groupId>local.sleeper</groupId><artifactId>warmup</artifactId><version>1</version><properties><maven.compiler.source>17</maven.compiler.source><maven.compiler.target>17</maven.compiler.target></properties></project>' > /tmp/sleeper-maven/pom.xml \
    && mvn --batch-mode --no-transfer-progress --file /tmp/sleeper-maven/pom.xml -Dmaven.repo.local=/opt/sleeper-cache/maven -DskipTests package \
    && rm -rf /tmp/sleeper-maven

RUN mkdir -p /opt/sleeper-cache/go-build \
    && GOENV=off CGO_ENABLED=1 GOTOOLCHAIN=local GOPROXY=off GOCACHE=/opt/sleeper-cache/go-build go build -p 4 std

LABEL org.aegis.sleeper.runner="0.2"
COPY record.py loopback.py build_project.py /opt/sleeper/
ENTRYPOINT ["/usr/local/bin/python", "-E", "-s", "/opt/sleeper/record.py"]
