# Example target image. Built by BANRYE from a disposable copy with --network none and no pull.
FROM python@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b
COPY server.py /app/server.py
WORKDIR /app
USER 65534:65534
CMD ["python", "-u", "/app/server.py"]
