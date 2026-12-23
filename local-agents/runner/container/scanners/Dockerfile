# The scanners that read a PR's code. They run with no network, so their rules are built in.
FROM python:3.13-slim-bookworm

ARG SEMGREP_VERSION=1.190.0
ARG GITLEAKS_VERSION=8.30.1

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git \
  && rm -rf /var/lib/apt/lists/* \
  && pip install --no-cache-dir "semgrep==${SEMGREP_VERSION}" \
  && cd /tmp \
  && arch=$(dpkg --print-architecture | sed 's/amd64/x64/') \
  && base="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}" \
  && file="gitleaks_${GITLEAKS_VERSION}_linux_${arch}.tar.gz" \
  && curl -sSfLO "$base/$file" \
  && curl -sSfL "$base/gitleaks_${GITLEAKS_VERSION}_checksums.txt" | grep " $file\$" | sha256sum -c - \
  && tar -xzf "$file" -C /usr/local/bin gitleaks \
  && rm "$file" \
  && mkdir -p /opt/rules /output /workspace \
  && for pack in javascript typescript react nextjs secrets; do \
       curl -sSfL "https://semgrep.dev/c/p/$pack" -o "/opt/rules/$pack.yaml" || exit 1; \
     done \
  && useradd --uid 1000 --create-home scanner && chown scanner /output

COPY scan.sh /opt/scan.sh
USER scanner
WORKDIR /workspace
CMD ["bash", "/opt/scan.sh"]
