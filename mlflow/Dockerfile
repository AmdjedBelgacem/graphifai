FROM python:3.14-slim

RUN pip install --no-cache-dir mlflow==2.20.0 boto3==1.38.0 psycopg2-binary==2.9.10

EXPOSE 5000

ENTRYPOINT ["mlflow", "server"]
CMD ["--host", "0.0.0.0", "--port", "5000"]
