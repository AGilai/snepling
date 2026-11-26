variable "region" {
  type    = string
  default = "il-central-1"
}

variable "extra_site_origins" {
  description = "Additional browser origins allowed to upload to the media bucket (e.g. the custom domain, later)."
  type        = list(string)
  default     = []
}
