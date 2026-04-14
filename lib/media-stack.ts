import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import { Construct } from 'constructs';
import * as path from 'path';

export class MediaStack extends cdk.Stack {
  public readonly rawBucket: s3.Bucket;
  public readonly processedBucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: cdk.StackProps) {
    super(scope, id, props);

    this.rawBucket = new s3.Bucket(this, 'RawMediaBucket', {
      bucketName: `sparq-media-raw-${this.account}`,
      lifecycleRules: [{ expiration: cdk.Duration.days(1) }], // clean up raw uploads
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT],
        allowedOrigins: ['*'],
        allowedHeaders: ['*'],
      }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    this.processedBucket = new s3.Bucket(this, 'ProcessedMediaBucket', {
      bucketName: `sparq-media-processed-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.distribution = new cloudfront.Distribution(this, 'SparqCDN', {
      defaultBehavior: {
        origin: new origins.S3Origin(this.processedBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      comment: 'Sparq media CDN',
    });

    // Media processor Lambda — triggered on raw upload
    const processorFn = new lambdaNodejs.NodejsFunction(this, 'MediaProcessor', {
      entry: path.join(__dirname, '../../backend/src/functions/media/processor.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      timeout: cdk.Duration.minutes(5),
      memorySize: 1024,
      bundling: { forceDockerBundling: false },
      environment: {
        PROCESSED_BUCKET: this.processedBucket.bucketName,
        CDN_BASE_URL: `https://${this.distribution.distributionDomainName}`,
      },
    });

    this.rawBucket.grantRead(processorFn);
    this.processedBucket.grantWrite(processorFn);
    this.rawBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(processorFn),
      { prefix: 'uploads/' }
    );

    new cdk.CfnOutput(this, 'CDNDomain', { value: this.distribution.distributionDomainName });
  }
}