import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import { AuthStack } from './auth-stack';
import { MediaStack } from './media-stack';
import * as path from 'path';

interface ApiStackProps extends cdk.StackProps {
  db: DatabaseStack;
  auth: AuthStack;
  media: MediaStack;
}

export class ApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const { db, auth, media } = props;

    const api = new apigateway.RestApi(this, 'SparqApi', {
      restApiName: 'sparq-api',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'CognitoAuth', {
      cognitoUserPools: [auth.userPool],
    });
    const auth_opts = { authorizer, authorizationType: apigateway.AuthorizationType.COGNITO };

    const commonEnv = {
      USERS_TABLE: db.usersTable.tableName,
      COVERS_TABLE: db.coversTable.tableName,
      PHOTOS_TABLE: db.photosTable.tableName,
      LIKES_TABLE: db.likesTable.tableName,
      MATCHES_TABLE: db.matchesTable.tableName,
      CONVERSATIONS_TABLE: db.conversationsTable.tableName,
      MESSAGES_TABLE: db.messagesTable.tableName,
      CIRCLE_TABLE: db.circleTable.tableName,
      RAW_MEDIA_BUCKET: media.rawBucket.bucketName,
      CDN_BASE_URL: `https://${media.distribution.distributionDomainName}`,
      COGNITO_USER_POOL_ID: auth.userPool.userPoolId,
      COGNITO_CLIENT_ID: auth.userPoolClient.userPoolClientId,
    };

    const mkFn = (name: string, entry: string, extraEnv?: Record<string, string>) =>
      new lambdaNodejs.NodejsFunction(this, name, {
        entry: path.join(__dirname, entry),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_20_X,
        timeout: cdk.Duration.seconds(30),
        memorySize: 256,
        environment: { ...commonEnv, ...extraEnv },
        bundling: { forceDockerBundling: false },
      });

    // Users
    const usersFn = mkFn('UsersFn', '../../backend/src/functions/users/index.ts');
    db.usersTable.grantReadWriteData(usersFn);
    const users = api.root.addResource('users');
    users.addMethod('POST', new apigateway.LambdaIntegration(usersFn));
    const user = users.addResource('{userId}');
    user.addMethod('GET', new apigateway.LambdaIntegration(usersFn), auth_opts);
    user.addMethod('PUT', new apigateway.LambdaIntegration(usersFn), auth_opts);

    // Covers
    const coversFn = mkFn('CoversFn', '../../backend/src/functions/covers/index.ts');
    db.coversTable.grantReadWriteData(coversFn);
    const covers = api.root.addResource('covers');
    covers.addMethod('GET', new apigateway.LambdaIntegration(coversFn), auth_opts);
    covers.addMethod('POST', new apigateway.LambdaIntegration(coversFn), auth_opts);
    covers.addResource('{itemId}').addMethod('DELETE', new apigateway.LambdaIntegration(coversFn), auth_opts);

    // Discover
    const discoverFn = mkFn('DiscoverFn', '../../backend/src/functions/discover/index.ts');
    db.usersTable.grantReadData(discoverFn);
    db.coversTable.grantReadData(discoverFn);
    db.likesTable.grantReadData(discoverFn);
    api.root.addResource('discover').addMethod('GET', new apigateway.LambdaIntegration(discoverFn), auth_opts);

    // Likes
    const likesFn = mkFn('LikesFn', '../../backend/src/functions/likes/index.ts');
    db.likesTable.grantReadWriteData(likesFn);
    db.matchesTable.grantReadWriteData(likesFn);
    db.conversationsTable.grantWriteData(likesFn);
    api.root.addResource('likes').addMethod('POST', new apigateway.LambdaIntegration(likesFn), auth_opts);

    // Matches
    const matchesFn = mkFn('MatchesFn', '../../backend/src/functions/matches/index.ts');
    db.matchesTable.grantReadData(matchesFn);
    db.usersTable.grantReadData(matchesFn);
    db.coversTable.grantReadData(matchesFn);
    db.photosTable.grantReadData(matchesFn);
    const matches = api.root.addResource('matches');
    matches.addMethod('GET', new apigateway.LambdaIntegration(matchesFn), auth_opts);

    // Circle
    const circleFn = mkFn('CircleFn', '../../backend/src/functions/circle/index.ts');
    db.circleTable.grantReadWriteData(circleFn);
    db.conversationsTable.grantReadWriteData(circleFn);
    const circle = api.root.addResource('circle');
    circle.addMethod('GET', new apigateway.LambdaIntegration(circleFn), auth_opts);
    circle.addResource('invite').addMethod('POST', new apigateway.LambdaIntegration(circleFn), auth_opts);
    circle.addResource('respond').addMethod('POST', new apigateway.LambdaIntegration(circleFn), auth_opts);
    circle.addResource('group').addMethod('POST', new apigateway.LambdaIntegration(circleFn), auth_opts);

    // Media
    const mediaFn = mkFn('MediaFn', '../../backend/src/functions/media/index.ts');
    media.rawBucket.grantPut(mediaFn);
    api.root.addResource('media').addResource('presign').addMethod('POST', new apigateway.LambdaIntegration(mediaFn), auth_opts);

    new cdk.CfnOutput(this, 'ApiUrl', { value: api.url });
  }
}