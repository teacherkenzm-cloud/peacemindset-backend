/**
 * storage.supabase.js — File storage using Supabase Storage
 * Drop-in replacement for storage.js (S3-based)
 *
 * To use: rename this to storage.js (or update imports)
 * Requires: npm install @supabase/supabase-js
 */
const { createClient } = require('@supabase/supabase-js');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const logger = require('./logger');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY // service role key — full storage access
);

const BUCKET_PAYMENTS = process.env.STORAGE_BUCKET_PAYMENTS || 'payment-screenshots';
const BUCKET_RESULTS = process.env.STORAGE_BUCKET_RESULTS || 'result-files';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_DOC_TYPES = ['application/pdf', 'text/csv'];

// Use memory storage — upload to Supabase after multer receives file
const memoryStorage = multer.memoryStorage();

function createUploader(allowedTypes, maxSizeMB = 10) {
  return multer({
    storage: memoryStorage,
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

// Upload file buffer to Supabase Storage, return public URL key
async function uploadToSupabase(buffer, originalName, bucket) {
  const ext = path.extname(originalName).toLowerCase() || '.bin';
  const key = `${uuidv4()}${ext}`;

  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(key, buffer, {
      contentType: getContentType(ext),
      upsert: false,
    });

  if (error) {
    logger.error('Supabase storage upload error:', error);
    throw new Error('File upload failed: ' + error.message);
  }

  return data.path;
}

// Get a short-lived signed URL (1 hour) for private files
async function getPresignedUrl(key, bucket = BUCKET_PAYMENTS) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(key, 3600);

  if (error) {
    logger.error('Supabase signed URL error:', error);
    return null;
  }

  return data.signedUrl;
}

async function deleteFile(key, bucket = BUCKET_PAYMENTS) {
  const { error } = await supabase.storage.from(bucket).remove([key]);
  if (error) logger.error('Supabase storage delete error:', error);
}

// Middleware: receive file in memory, upload to Supabase, attach .key to req.file
function supabaseUpload(bucket, allowedTypes, maxSizeMB = 10) {
  const upload = createUploader(allowedTypes, maxSizeMB);

  return [
    upload.single('screenshot'),  // or 'file'
    async (req, res, next) => {
      if (!req.file) return next();
      try {
        const key = await uploadToSupabase(req.file.buffer, req.file.originalname, bucket);
        req.file.key = key;
        req.file.location = key; // compatibility
        next();
      } catch (err) {
        next(err);
      }
    },
  ];
}

function getContentType(ext) {
  const map = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf',
    '.csv': 'text/csv', '.mp3': 'audio/mpeg', '.webm': 'audio/webm',
  };
  return map[ext] || 'application/octet-stream';
}

// Drop-in replacements for existing uploader middleware
const paymentUploader = {
  single: () => supabaseUpload(BUCKET_PAYMENTS, ALLOWED_IMAGE_TYPES, 5),
};

const resultUploader = {
  single: () => supabaseUpload(BUCKET_RESULTS, [...ALLOWED_DOC_TYPES, ...ALLOWED_IMAGE_TYPES], 20),
};

// For CSV (needs buffer, so use memory storage directly)
const csvUploader = multer({ storage: memoryStorage, limits: { fileSize: 20 * 1024 * 1024 } });

module.exports = {
  paymentUploader,
  resultUploader,
  csvUploader,
  getPresignedUrl,
  deleteFile,
  uploadToSupabase,
  BUCKET_PAYMENTS,
  BUCKET_RESULTS,
};
