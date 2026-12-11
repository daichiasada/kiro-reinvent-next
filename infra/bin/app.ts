#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { CompanionStack } from '../lib/companion-stack';

const app = new cdk.App();

// T-010 intentionally passes no `env`:
// - the owner has not decided the target account or region yet;
// - the stack must stay environment-agnostic so `cdk synth` needs no credentials;
// - do not deploy this stack until account/region/data ownership is decided.
new CompanionStack(app, 'ReInventCompanion', {
  description:
    're:Invent Companion Next foundation skeleton. Empty by design; data/auth/hosting resources are added in later tasks.',
});

app.synth();
