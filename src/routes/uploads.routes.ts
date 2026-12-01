import { Router } from 'express';
import { uploadsController } from '../controllers/uploads.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { upload } from '../utils/upload';

const router = Router();

// Generic image upload (blog covers, exercise images, ...) — staff only.
router.post('/image', authenticate, authorize('ADMIN', 'SUPER_ADMIN', 'COACH'), upload.single('image'), asyncHandler(uploadsController.image));

// Generic document upload (image or PDF) — any authenticated user; used for
// coach plan PDFs and library images. Trainee payment proofs use the
// dedicated POST /payments/:id/proof flow instead.
router.post('/document', authenticate, upload.single('file'), asyncHandler(uploadsController.document));

export default router;
