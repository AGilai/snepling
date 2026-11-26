output "site_url" { value = "https://${aws_cloudfront_distribution.site.domain_name}" }
output "distribution_id" { value = aws_cloudfront_distribution.site.id }
output "web_bucket" { value = aws_s3_bucket.web.bucket }
output "media_bucket" { value = aws_s3_bucket.media.bucket }
output "user_pool_id" { value = aws_cognito_user_pool.users.id }
output "user_pool_client_id" { value = aws_cognito_user_pool_client.web.id }
output "function_name" { value = aws_lambda_function.web.function_name }
output "function_url" { value = aws_lambda_function_url.web.function_url }
