terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

resource "aws_ecs_cluster" "agri" {
  name = "agri-platform"
}

resource "aws_ecr_repository" "api_gateway" {
  name = "agri-api-gateway"
}

resource "aws_ecr_repository" "auth_service" {
  name = "agri-auth-service"
}

output "cluster_name" {
  value = aws_ecs_cluster.agri.name
}
