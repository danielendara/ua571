#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { Ua571WebStack } from '../lib/web-stack';

const app = new cdk.App();

/**
 * CloudFront ACM certificates must live in us-east-1.
 * Deploy this stack to us-east-1 even if other apps use other regions.
 */
// With no AWS credentials the CDK CLI leaves CDK_DEFAULT_ACCOUNT unset, and the
// hosted-zone lookup in the stack then fails before synthesis. Fall back to a
// placeholder account and a placeholder hosted-zone context entry so
// `cdk synth` works offline. With credentials, the CLI sets the real account
// and the real lookup is unchanged.
const PLACEHOLDER_ACCOUNT = '111111111111';
const account = process.env.CDK_DEFAULT_ACCOUNT || PLACEHOLDER_ACCOUNT;

const env = {
  account,
  region: 'us-east-1',
};

// Only consulted when the placeholder account is in use (see above).
if (account === PLACEHOLDER_ACCOUNT) {
  const hostedZoneName = app.node.tryGetContext('hostedZoneName') as string;
  app.node.setContext(
    `hosted-zone:account=${PLACEHOLDER_ACCOUNT}:domainName=${hostedZoneName}:region=us-east-1`,
    { Id: '/hostedzone/ZONEID', Name: `${hostedZoneName}.` },
  );
}

new Ua571WebStack(app, 'Ua571WebStack', {
  env,
  description: 'ua571.danielendara.com — static WASM console (S3 + CloudFront + Route53)',
  tags: {
    Project: 'ua571',
    ManagedBy: 'cdk',
  },
});

app.synth();
