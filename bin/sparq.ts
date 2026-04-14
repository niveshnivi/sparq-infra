#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/database-stack';
import { AuthStack } from '../lib/auth-stack';
import { MediaStack } from '../lib/media-stack';
import { ApiStack } from '../lib/api-stack';
import { ChatStack } from '../lib/chat-stack';

const app = new cdk.App();
const env = { account: '309108358719', region: 'us-east-1' };

const db = new DatabaseStack(app, 'SparqDatabase', { env });
const auth = new AuthStack(app, 'SparqAuth', { env });
const media = new MediaStack(app, 'SparqMedia', { env });
const api = new ApiStack(app, 'SparqApi', { env, db, auth, media });
const chat = new ChatStack(app, 'SparqChat', { env, db });