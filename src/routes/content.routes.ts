import { Router } from 'express';
import { contactController, conversationsController, notificationsController } from '../controllers/comms.controller';
import {
  achievementsController,
  adminController,
  blogController,
  platformController,
  settingsController,
  storiesController,
} from '../controllers/content.controller';
import { authenticate, authorize, optionalAuth } from '../middlewares/auth';
import { asyncHandler } from '../middlewares/error';
import { validate } from '../middlewares/validate';
import { ADMIN_ROLES, STAFF_ROLES } from '../utils/types';
import {
  achievementPatchSchema,
  achievementSchema,
  awardAchievementSchema,
  blogPostPatchSchema,
  blogPostSchema,
  broadcastNotificationSchema,
  contactMessageSchema,
  conversationSchema,
  listQuerySchema,
  messageSchema,
  notificationSchema,
  settingsSchema,
  successStoryPatchSchema,
  successStorySchema,
} from '../validators/schemas';

const router = Router();

// Conversations & messages
router.get('/conversations', authenticate, asyncHandler(conversationsController.list));
router.post('/conversations', authenticate, validate(conversationSchema), asyncHandler(conversationsController.create));
router.get('/conversations/:id/messages', authenticate, asyncHandler(conversationsController.messages));
router.post('/conversations/:id/messages', authenticate, validate(messageSchema), asyncHandler(conversationsController.send));

// Notifications
router.get('/notifications', authenticate, asyncHandler(notificationsController.list));
router.get('/notifications/mine', authenticate, asyncHandler(notificationsController.list));
router.get('/notifications/unread-count', authenticate, asyncHandler(notificationsController.unreadCount));
router.post('/notifications', authenticate, authorize(...ADMIN_ROLES), validate(notificationSchema), asyncHandler(notificationsController.create));
router.post('/notifications/broadcast', authenticate, authorize(...ADMIN_ROLES), validate(broadcastNotificationSchema), asyncHandler(notificationsController.broadcast));
router.post('/notifications/read-all', authenticate, asyncHandler(notificationsController.markAllRead));
router.patch('/notifications/:id/read', authenticate, asyncHandler(notificationsController.markRead));
router.delete('/notifications/:id', authenticate, asyncHandler(notificationsController.remove));

// Contact messages
router.post('/contact', validate(contactMessageSchema), asyncHandler(contactController.create));
router.get('/contact', authenticate, authorize(...ADMIN_ROLES), asyncHandler(contactController.list));
router.patch('/contact/:id/read', authenticate, authorize(...ADMIN_ROLES), asyncHandler(contactController.markRead));
router.delete('/contact/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(contactController.remove));

// Blog
router.get('/blog', optionalAuth, validate(listQuerySchema, 'query'), asyncHandler(blogController.listPublic));
router.get('/blog/admin/all', authenticate, authorize(...ADMIN_ROLES), validate(listQuerySchema, 'query'), asyncHandler(blogController.listAdmin));
router.get('/blog/:slug', optionalAuth, asyncHandler(blogController.getBySlug));
router.post('/blog', authenticate, authorize(...STAFF_ROLES), validate(blogPostSchema), asyncHandler(blogController.create));
router.patch('/blog/:id', authenticate, authorize(...STAFF_ROLES), validate(blogPostPatchSchema), asyncHandler(blogController.update));
router.delete('/blog/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(blogController.remove));

// Success stories
router.get('/stories', asyncHandler(storiesController.listPublic));
router.get('/stories/admin/all', authenticate, authorize(...ADMIN_ROLES), asyncHandler(storiesController.listAdmin));
router.post('/stories', authenticate, authorize(...ADMIN_ROLES), validate(successStorySchema), asyncHandler(storiesController.create));
router.patch('/stories/:id', authenticate, authorize(...ADMIN_ROLES), validate(successStoryPatchSchema), asyncHandler(storiesController.update));
router.delete('/stories/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(storiesController.remove));

// Achievements
router.get('/achievements', asyncHandler(achievementsController.list));
router.get('/achievements/mine', authenticate, asyncHandler(achievementsController.mine));
router.post('/achievements', authenticate, authorize(...ADMIN_ROLES), validate(achievementSchema), asyncHandler(achievementsController.create));
router.patch('/achievements/:id', authenticate, authorize(...ADMIN_ROLES), validate(achievementPatchSchema), asyncHandler(achievementsController.update));
router.delete('/achievements/:id', authenticate, authorize(...ADMIN_ROLES), asyncHandler(achievementsController.remove));
router.post('/achievements/:id/award', authenticate, authorize(...STAFF_ROLES), validate(awardAchievementSchema), asyncHandler(achievementsController.award));
router.get('/achievements/trainee/:traineeId', authenticate, authorize(...STAFF_ROLES), asyncHandler(achievementsController.forTrainee));

// Platform settings
router.get('/settings', optionalAuth, asyncHandler(settingsController.getAll));
router.get('/settings/public', asyncHandler(settingsController.getPublic));
router.get('/settings/:key', optionalAuth, asyncHandler(settingsController.get));
router.put('/settings', authenticate, authorize(...ADMIN_ROLES), validate(settingsSchema), asyncHandler(settingsController.setMany));
router.post('/settings/test-email', authenticate, authorize(...ADMIN_ROLES), asyncHandler(settingsController.testEmail));

// Public platform stats (no auth — real counters for marketing pages)
router.get('/stats', asyncHandler(platformController.publicStats));

// Admin & coach analytics
router.get('/admin/stats', authenticate, authorize(...ADMIN_ROLES), asyncHandler(adminController.stats));
router.get('/admin/activity-log', authenticate, authorize(...ADMIN_ROLES), asyncHandler(adminController.activityLog));
router.get('/admin/coaches/performance', authenticate, authorize(...ADMIN_ROLES), asyncHandler(adminController.coachesPerformance));
router.get('/coach/analytics', authenticate, authorize('COACH'), asyncHandler(adminController.coachAnalytics));
router.get('/coach/revenue', authenticate, authorize('COACH'), asyncHandler(adminController.coachRevenue));

export default router;
