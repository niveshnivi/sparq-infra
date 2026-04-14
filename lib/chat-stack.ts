import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import * as path from 'path';

interface ChatStackProps extends cdk.StackProps {
  db: DatabaseStack;
}

export class ChatStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ChatStackProps) {
    super(scope, id, props);

    const { db } = props;

    const chatFn = new lambdaNodejs.NodejsFunction(this, 'ChatFn', {
      entry: path.join(__dirname, '../../backend/src/functions/chat/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
      bundling: { forceDockerBundling: false },
      environment: {
        CONNECTIONS_TABLE: db.connectionsTable.tableName,
        MESSAGES_TABLE: db.messagesTable.tableName,
      },
    });

    db.connectionsTable.grantReadWriteData(chatFn);
    db.messagesTable.grantReadWriteData(chatFn);

    const wsApi = new apigwv2.WebSocketApi(this, 'SparqWsApi', {
      apiName: 'sparq-chat',
      connectRouteOptions: { integration: new integrations.WebSocketLambdaIntegration('ConnectInt', chatFn) },
      disconnectRouteOptions: { integration: new integrations.WebSocketLambdaIntegration('DisconnectInt', chatFn) },
      defaultRouteOptions: { integration: new integrations.WebSocketLambdaIntegration('DefaultInt', chatFn) },
    });

    wsApi.addRoute('sendMessage', { integration: new integrations.WebSocketLambdaIntegration('SendInt', chatFn) });
    wsApi.addRoute('typing', { integration: new integrations.WebSocketLambdaIntegration('TypingInt', chatFn) });

    const stage = new apigwv2.WebSocketStage(this, 'SparqWsStage', {
      webSocketApi: wsApi,
      stageName: 'prod',
      autoDeploy: true,
    });

    // Allow chatFn to post back to connections
    wsApi.grantManageConnections(chatFn);

    new cdk.CfnOutput(this, 'WsApiUrl', { value: stage.url });
  }
}