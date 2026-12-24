# Malware scanning for uploads (BP-36, docs/malware-scanning.md §3).
#
# GuardDuty scans each object as it is created and tags it with
# `GuardDutyMalwareScanStatus`; the API's `GuardDutyTagScanner` reads that tag
# and parses only a file tagged NO_THREATS_FOUND. Off unless
# `var.resume_malware_scan` -- see that variable for why.
#
# Only the buckets that take a file somebody sent us. `exports` and
# `audit_archive` hold what we wrote.

locals {
  # Where each bucket keeps its files. An upload lands under `uploads/` and is
  # then copied here (`storage.take_upload`), and a copy is scanned like any new
  # object: without the prefix every file is scanned, and billed, twice.
  malware_scanned_prefixes = {
    resumes         = "resumes/"
    kyb_documents   = "kyb/"
    interview_audio = "interview-audio/"
  }
  malware_scanned_buckets = var.resume_malware_scan ? toset(keys(local.malware_scanned_prefixes)) : toset([])
}

data "aws_iam_policy_document" "guardduty_malware_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["malware-protection-plan.guardduty.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "guardduty_malware" {
  count              = var.resume_malware_scan ? 1 : 0
  name               = "${var.project}-guardduty-malware-${var.environment}"
  assume_role_policy = data.aws_iam_policy_document.guardduty_malware_trust.json
}

# The permissions AWS documents for a malware protection plan role: read and
# tag the object, and manage the EventBridge rule it uses to hear about new
# objects. Scoped to the scanned buckets.
data "aws_iam_policy_document" "guardduty_malware" {
  statement {
    sid    = "EventBridgeManagedRule"
    effect = "Allow"
    actions = [
      "events:PutRule",
      "events:DeleteRule",
      "events:PutTargets",
      "events:RemoveTargets",
    ]
    resources = ["arn:aws:events:${var.aws_region}:${data.aws_caller_identity.current.account_id}:rule/DO-NOT-DELETE-AmazonGuardDutyMalwareProtectionS3*"]
    condition {
      test     = "StringLike"
      variable = "events:ManagedBy"
      values   = ["malware-protection-plan.guardduty.amazonaws.com"]
    }
  }

  statement {
    sid       = "EventBridgeDescribe"
    effect    = "Allow"
    actions   = ["events:DescribeRule", "events:ListTargetsByRule"]
    resources = ["arn:aws:events:${var.aws_region}:${data.aws_caller_identity.current.account_id}:rule/DO-NOT-DELETE-AmazonGuardDutyMalwareProtectionS3*"]
  }

  statement {
    sid    = "BucketNotifications"
    effect = "Allow"
    actions = [
      "s3:PutBucketNotification",
      "s3:GetBucketNotification",
      "s3:GetBucketLocation",
      "s3:ListBucket",
    ]
    resources = [for k in local.malware_scanned_buckets : aws_s3_bucket.this[k].arn]
  }

  statement {
    sid    = "ScanAndTag"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:GetObjectVersion",
      "s3:GetObjectTagging",
      "s3:GetObjectVersionTagging",
      "s3:PutObjectTagging",
      "s3:PutObjectVersionTagging",
    ]
    resources = [for k in local.malware_scanned_buckets : "${aws_s3_bucket.this[k].arn}/*"]
  }

  statement {
    sid       = "ValidationObject"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = [for k in local.malware_scanned_buckets : "${aws_s3_bucket.this[k].arn}/malware-protection-resource-validation-object"]
  }
}

resource "aws_iam_role_policy" "guardduty_malware" {
  count  = var.resume_malware_scan ? 1 : 0
  name   = "malware-protection-plan"
  role   = aws_iam_role.guardduty_malware[0].id
  policy = data.aws_iam_policy_document.guardduty_malware.json
}

resource "aws_guardduty_malware_protection_plan" "uploads" {
  for_each = local.malware_scanned_buckets

  role = aws_iam_role.guardduty_malware[0].arn

  protected_resource {
    s3_bucket {
      bucket_name     = aws_s3_bucket.this[each.key].id
      object_prefixes = [local.malware_scanned_prefixes[each.key]]
    }
  }

  actions {
    tagging {
      status = "ENABLED" # writes GuardDutyMalwareScanStatus, which the API reads
    }
  }

  depends_on = [aws_iam_role_policy.guardduty_malware]
}
