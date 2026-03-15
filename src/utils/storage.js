const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const multerS3 = require('multer-s3');
const path = require('path');
const logger = require('./logger');

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'af-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
  ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
});

const BUCKET = process.env.S3_BUCKET || 'peace-mindset-files';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_DOC_TYPES = ['application/pdf', 'text/csv', 'application/vnd.ms-excel'];

function createUploader(folder, allowedTypes, maxSizeMB = 10) {
  return multer({
    storage: multerS3({
      s3: s3Client,
      bucket: BUCKET,
      contentType: multerS3.AUTO_CONTENT_TYPE,
      key: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const filename = `${folder}/${uuidv4()}${ext}`;
        cb(null, filename);
      },
    }),
    fileFilter: (req, file, cb) => {
      if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error(`Invalid file type. Allowed: ${allowedTypes.join(', ')}`), false);
      }
    },
    limits: { fileSize: maxSizeMB * 1024 * 1024 },
  });
}

const paymentUploader = createUploader('payments', ALLOWED_IMAGE_TYPES, 5);
const resultUploader = createUploader('results', [...ALLOWED_DOC_TYPES, ...ALLOWED_IMAGE_TYPES], 20);

async function getPresignedUrl(key, expiresIn = 3600) {
  const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  return getSignedUrl(s3Client, command, { expiresIn });
}

async function deleteFile(key) {
  try {
    await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } catch (err) {
    logger.error('S3 delete error:', err);
  }
}

async function uploadBuffer(buffer, key, contentType) {
  await s3Client.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  }));
  return key;
}

module.exports = {
  paymentUploader,
  resultUploader,
  getPresignedUrl,
  deleteFile,
  uploadBuffer,
  s3Client,
  BUCKET,
};
