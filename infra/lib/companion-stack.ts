import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';

/**
 * ReInventCompanion
 *
 * T-010 foundation stack. It is intentionally EMPTY: no S3 buckets, no DynamoDB
 * tables, no Cognito user/identity pools, no CloudFront distributions, no Lambda
 * functions, and no production deploy.
 *
 * The owner has not decided the AWS account, region, or data-ownership model yet.
 * Adding any user-data resource here would risk an unscoped or wrongly owned
 * data plane, so this stack only exposes synth-safe outputs for later wiring.
 */
export class CompanionStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // ---------------------------------------------------------------------
    // Data plane (NOT created in T-010)
    // ---------------------------------------------------------------------
    // Add these only after the owner decides account / region / data ownership.
    // Every resource must be scoped to the caller's Cognito identity ID.
    //
    // - Auth:  reuse the existing Cognito user pool + identity pool (import,
    //          never create a second login). Planned for T-022.
    // - Data:  owner-scoped S3 buckets (backup / share / exports) and
    //          DynamoDB tables (shares / tokens / app data), with
    //          `dynamodb:LeadingKeys` and per-identity S3 prefixes.
    // - API:   Lambda Function URLs or API Gateway with AWS_IAM auth.
    // - AI:    Bedrock access only through services/shared/model-policy.ts.
    // - Web:   S3 + CloudFront hosting is part of T-011 / a later hosting task.
    // ---------------------------------------------------------------------

    // Synth-safe outputs only. `stackName` / `stackId` resolve to CloudFormation
    // pseudo parameters, so `cdk synth` works without an account or region.
    new CfnOutput(this, 'StackName', {
      description: 'Deployed CloudFormation stack name (safe to synth offline).',
      value: this.stackName,
    });

    new CfnOutput(this, 'StackId', {
      description: 'CloudFormation stack id token (safe to synth offline).',
      value: this.stackId,
    });

    new CfnOutput(this, 'DataPlaneStatus', {
      description: 'T-010 intentionally provisions no user-data resources.',
      value: 'not-provisioned',
    });
  }
}
