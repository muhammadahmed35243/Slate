import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// Single image in memory (max 2 MB), field name "file".
// Usage: router.post('/avatar', uploadImage, handler) → req.file.buffer / mimetype
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    IMAGE_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(AppError.badRequest('Only PNG, JPEG or WebP images are allowed')),
}).single('file');

export const uploadImage = (req, res, next) =>
  imageUpload(req, res, (err) => {
    if (!err) {
      if (!req.file) return next(AppError.badRequest('Attach an image in the "file" field'));
      return next();
    }
    if (err instanceof multer.MulterError) {
      return next(AppError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 2 MB or smaller' : err.message));
    }
    next(err);
  });
