# Dedicated to product mail. Cognito identity emails use their existing configuration.
variable "enable_notification_feedback" {
  type        = bool
  default     = false
  description = "Create the SES event destination and private queue for the notification worker."
}

variable "notification_feedback_alarm_topic_arn" {
  type        = string
  default     = ""
  description = "Existing operations SNS topic for feedback alarms. Use a separate topic from the event stream."
}

locals {
  feedback_enabled = local.email_enabled && var.enable_notification_feedback
  feedback_name    = "${var.project}-mail-feedback-${var.environment}"
}

resource "aws_sesv2_configuration_set" "feedback" {
  count                  = local.feedback_enabled ? 1 : 0
  configuration_set_name = local.feedback_name
}

resource "aws_sns_topic" "feedback" {
  count = local.feedback_enabled ? 1 : 0
  name  = local.feedback_name
}

resource "aws_sns_topic_policy" "feedback" {
  count = local.feedback_enabled ? 1 : 0
  arn   = aws_sns_topic.feedback[0].arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ses.amazonaws.com" }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.feedback[0].arn
      Condition = {
        StringEquals = { "AWS:SourceAccount" = data.aws_caller_identity.current.account_id }
        ArnEquals    = { "AWS:SourceArn" = aws_sesv2_configuration_set.feedback[0].arn }
      }
    }]
  })
}

resource "aws_sqs_queue" "feedback_dlq" {
  count                     = local.feedback_enabled ? 1 : 0
  name                      = "${local.feedback_name}-dlq"
  sqs_managed_sse_enabled   = true
  message_retention_seconds = 604800
}

resource "aws_sqs_queue" "feedback" {
  count                      = local.feedback_enabled ? 1 : 0
  name                       = local.feedback_name
  sqs_managed_sse_enabled    = true
  visibility_timeout_seconds = 120
  message_retention_seconds  = 345600
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.feedback_dlq[0].arn
    maxReceiveCount     = 5
  })
}

resource "aws_sqs_queue_policy" "feedback" {
  count     = local.feedback_enabled ? 1 : 0
  queue_url = aws_sqs_queue.feedback[0].url
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "sns.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.feedback[0].arn
      Condition = { ArnEquals = { "aws:SourceArn" = aws_sns_topic.feedback[0].arn } }
      }, {
      Effect    = "Deny"
      Principal = "*"
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.feedback[0].arn
      Condition = { ArnNotEquals = { "aws:SourceArn" = aws_sns_topic.feedback[0].arn } }
    }]
  })
}

resource "aws_sns_topic_subscription" "feedback" {
  count                = local.feedback_enabled ? 1 : 0
  topic_arn            = aws_sns_topic.feedback[0].arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.feedback[0].arn
  raw_message_delivery = false
  depends_on           = [aws_sqs_queue_policy.feedback]
}

resource "aws_sesv2_configuration_set_event_destination" "feedback" {
  count                  = local.feedback_enabled ? 1 : 0
  configuration_set_name = aws_sesv2_configuration_set.feedback[0].configuration_set_name
  event_destination_name = "notification-feedback"
  event_destination {
    enabled              = true
    matching_event_types = ["BOUNCE", "COMPLAINT", "DELIVERY"]
    sns_destination {
      topic_arn = aws_sns_topic.feedback[0].arn
    }
  }
  depends_on = [aws_sns_topic_policy.feedback, aws_sns_topic_subscription.feedback]
}

output "notification_feedback_environment" {
  value = local.feedback_enabled ? {
    NOTIFICATIONS_FEEDBACK_QUEUE_URL    = aws_sqs_queue.feedback[0].url
    NOTIFICATIONS_FEEDBACK_TOPIC_ARN    = aws_sns_topic.feedback[0].arn
    NOTIFICATIONS_SES_CONFIGURATION_SET = aws_sesv2_configuration_set.feedback[0].configuration_set_name
  } : {}
}

resource "aws_cloudwatch_metric_alarm" "feedback" {
  for_each = local.feedback_enabled ? {
    backlog = {
      metric    = "ApproximateAgeOfOldestMessage"
      queue     = aws_sqs_queue.feedback[0].name
      threshold = 300
    }
    dead_letters = {
      metric    = "ApproximateNumberOfMessagesVisible"
      queue     = aws_sqs_queue.feedback_dlq[0].name
      threshold = 1
    }
  } : {}
  alarm_name          = "${local.feedback_name}-${each.key}"
  alarm_description   = "Inspect notification feedback worker failures and queue age. Treat payloads as private."
  namespace           = "AWS/SQS"
  metric_name         = each.value.metric
  dimensions          = { QueueName = each.value.queue }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  treat_missing_data  = "notBreaching"
  alarm_actions       = compact([var.notification_feedback_alarm_topic_arn])
}
