# Adjutant 12.0.0 (OpenStack 2026.1) + the Skyline console feature set (plugin/), served by gunicorn on :5050.
# Kolla 2026.1 ships no Adjutant image or role, so the console builds its own (see docs/ADJUTANT.md).
#
#   docker build -t 10.0.29.5:5000/skyline/adjutant:12.0.0-<rev> adjutant
#
# The config is mounted read-only at /etc/adjutant/adjutant.yaml (0600, owned by uid 42480); it holds every secret.
FROM python:3.12-slim-bookworm AS build
ARG ADJUTANT_VERSION=12.0.0
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential pkg-config default-libmysqlclient-dev \
 && rm -rf /var/lib/apt/lists/*
COPY plugin /src/plugin
RUN python -m venv /opt/adjutant \
 && /opt/adjutant/bin/pip install --no-cache-dir \
      "python-adjutant==${ADJUTANT_VERSION}" "mysqlclient>=2.2" "gunicorn>=22" /src/plugin

FROM python:3.12-slim-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends libmariadb3 wget \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 42480 adjutant && useradd -u 42480 -g adjutant -d /var/lib/adjutant -m -s /usr/sbin/nologin adjutant
COPY --from=build /opt/adjutant /opt/adjutant
ENV PATH=/opt/adjutant/bin:$PATH \
    ADJUTANT_CONFIG_FILE=/etc/adjutant/adjutant.yaml \
    DJANGO_SETTINGS_MODULE=adjutant.settings \
    PYTHONUNBUFFERED=1
USER adjutant
WORKDIR /var/lib/adjutant
EXPOSE 5050
# adjutant.wsgi wraps the Django app in keystonemiddleware (delay_auth_decision: anonymous requests still reach it)
CMD ["gunicorn", "--bind", "0.0.0.0:5050", "--workers", "3", "--timeout", "120", \
     "--access-logfile", "-", "--error-logfile", "-", "adjutant.wsgi:application"]
