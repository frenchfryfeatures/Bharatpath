#!/usr/bin/env bash
# Seven buckets, each with its own lifecycle in real AWS. All private, always.
set -euo pipefail

for bucket in resumes kyb-documents interview-audio exports audit-archive course-media profile-images; do
  awslocal s3 mb "s3://bharatpath-${bucket}" || true
  awslocal s3api put-public-access-block \
    --bucket "bharatpath-${bucket}" \
    --public-access-block-configuration \
      "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true" || true
done

# Browser interview answers upload directly to the local S3 bucket.
awslocal s3api put-bucket-cors --bucket bharatpath-interview-audio \
  --cors-configuration '{"CORSRules":[{"AllowedOrigins":["http://localhost:3000","http://127.0.0.1:3000"],"AllowedMethods":["GET","HEAD","PUT"],"AllowedHeaders":["*"],"MaxAgeSeconds":600}]}'

awslocal sqs create-queue --queue-name bharatpath-default || true
awslocal sqs create-queue --queue-name bharatpath-default-dlq || true

echo "localstack ready: 7 buckets, 2 queues"
