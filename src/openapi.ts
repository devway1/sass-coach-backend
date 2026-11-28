const ok = (description: string) => ({
  '200': { description },
  '400': { description: 'بيانات غير صالحة' },
  '401': { description: 'غير مصرح' },
  '403': { description: 'صلاحيات غير كافية' },
});

const body = (ref: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'SASS-Coach API',
    version: '1.0.0',
    description:
      'REST API for the SASS-Coach online coaching platform. Auth: Bearer access token (15m) + rotating refresh token (httpOnly cookie). Payments are created PENDING and only become CONFIRMED via an admin confirmation or a real gateway webhook — never automatically.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Local' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Register: {
        type: 'object',
        required: ['email', 'password', 'fullName'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          fullName: { type: 'string' },
          phone: { type: 'string' },
          age: { type: 'number' },
          gender: { type: 'string', enum: ['MALE', 'FEMALE'] },
          currentWeight: { type: 'number' },
          targetWeight: { type: 'number' },
          height: { type: 'number' },
          goal: { type: 'string', enum: ['MUSCLE_GAIN', 'FAT_LOSS', 'BODY_RECOMPOSITION', 'FITNESS', 'COMPETITION'] },
          activityLevel: { type: 'string', enum: ['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE'] },
        },
      },
      Login: {
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string' }, password: { type: 'string' } },
      },
      Package: {
        type: 'object',
        required: ['name', 'price'],
        properties: {
          name: { type: 'string' }, price: { type: 'number' }, currency: { type: 'string' },
          durationMonths: { type: 'integer' }, features: { type: 'array', items: { type: 'string' } },
          isPopular: { type: 'boolean' }, isActive: { type: 'boolean' },
        },
      },
      Coupon: {
        type: 'object',
        required: ['code', 'value'],
        properties: {
          code: { type: 'string' }, type: { type: 'string', enum: ['PERCENTAGE', 'FIXED'] },
          value: { type: 'number' }, maxUses: { type: 'integer' }, isActive: { type: 'boolean' },
        },
      },
      SubscriptionCreate: {
        type: 'object',
        required: ['packageId'],
        properties: { packageId: { type: 'string' }, traineeId: { type: 'string' }, couponCode: { type: 'string' }, method: { type: 'string' } },
      },
      CheckIn: {
        type: 'object',
        required: ['weight'],
        properties: {
          weekNumber: { type: 'integer' }, weight: { type: 'number' }, bodyFat: { type: 'number' },
          measurements: { type: 'object' }, notes: { type: 'string' },
        },
      },
      WorkoutPlan: {
        type: 'object',
        required: ['traineeId', 'title'],
        properties: {
          traineeId: { type: 'string' }, title: { type: 'string' },
          days: { type: 'array', items: { type: 'object' } },
        },
      },
      NutritionPlan: {
        type: 'object',
        required: ['traineeId', 'title'],
        properties: {
          traineeId: { type: 'string' }, title: { type: 'string' }, totalCalories: { type: 'integer' },
          meals: { type: 'array', items: { type: 'object' } },
        },
      },
      BlogPost: {
        type: 'object',
        required: ['title', 'content'],
        properties: { title: { type: 'string' }, content: { type: 'string' }, category: { type: 'string' }, isPublished: { type: 'boolean' } },
      },
      ContactMessage: {
        type: 'object',
        required: ['name', 'email', 'subject', 'message'],
        properties: { name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, subject: { type: 'string' }, message: { type: 'string' } },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/health': { get: { summary: 'Health check', security: [], responses: ok('OK') } },
    '/api/auth/register': { post: { summary: 'Register a trainee (creates User + TraineeProfile)', security: [], requestBody: body('Register'), responses: ok('Created') } },
    '/api/auth/login': { post: { summary: 'Login', security: [], requestBody: body('Login'), responses: ok('Tokens + user') } },
    '/api/auth/refresh': { post: { summary: 'Rotate refresh token (cookie or body)', security: [], responses: ok('New tokens') } },
    '/api/auth/logout': { post: { summary: 'Logout (revokes refresh token)', responses: ok('OK') } },
    '/api/auth/forgot-password': { post: { summary: 'Request password reset email', security: [], responses: ok('OK') } },
    '/api/auth/reset-password': { post: { summary: 'Reset password with token', security: [], responses: ok('OK') } },
    '/api/auth/change-password': { post: { summary: 'Change password (authenticated)', responses: ok('OK') } },
    '/api/auth/me': {
      get: { summary: 'Current user + profile', responses: ok('User') },
      patch: { summary: 'Update profile', responses: ok('Updated') },
    },
    '/api/auth/me/avatar': { post: { summary: 'Upload avatar (multipart, field: avatar)', responses: ok('URL') } },
    '/api/users': {
      get: { summary: 'Admin: list users (search/role/status filters)', responses: ok('Page') },
      post: { summary: 'Admin: create user', responses: ok('Created') },
    },
    '/api/users/{id}': {
      get: { summary: 'Get user', responses: ok('User') },
      patch: { summary: 'Admin: update user / role / status / coach', responses: ok('Updated') },
      delete: { summary: 'Admin: delete user', responses: ok('Deleted') },
    },
    '/api/coaches': { get: { summary: 'Public coach list', security: [], responses: ok('Coaches') } },
    '/api/coaches/me/trainees': { get: { summary: 'Coach: my trainees', responses: ok('Trainees') } },
    '/api/coaches/me/profile': { patch: { summary: 'Coach: update own profile', responses: ok('Updated') } },
    '/api/coaches/{id}/assign': { post: { summary: 'Assign a trainee to a coach', responses: ok('Assigned') } },
    '/api/trainees/{id}/progress': { get: { summary: 'Trainee progress (check-ins, weight series, subscriptions)', responses: ok('Progress') } },
    '/api/packages': {
      get: { summary: 'Public active packages', security: [], responses: ok('Packages') },
      post: { summary: 'Admin: create package', requestBody: body('Package'), responses: ok('Created') },
    },
    '/api/packages/{id}': {
      patch: { summary: 'Admin: update package', responses: ok('Updated') },
      delete: { summary: 'Admin: delete package', responses: ok('Deleted') },
    },
    '/api/coupons': {
      get: { summary: 'Admin: list coupons', responses: ok('Coupons') },
      post: { summary: 'Admin: create coupon', requestBody: body('Coupon'), responses: ok('Created') },
    },
    '/api/coupons/validate': { post: { summary: 'Validate a coupon against an amount', responses: ok('Discount result') } },
    '/api/subscriptions': {
      get: { summary: 'List subscriptions (own for trainees)', responses: ok('Page') },
      post: { summary: 'Create subscription + PENDING payment', requestBody: body('SubscriptionCreate'), responses: ok('Created') },
    },
    '/api/subscriptions/{id}/cancel': { post: { summary: 'Cancel subscription', responses: ok('Cancelled') } },
    '/api/payments': { get: { summary: 'List payments', responses: ok('Page') } },
    '/api/payments/{id}/confirm': { post: { summary: 'Admin: manually confirm a payment (activates subscription)', responses: ok('Confirmed') } },
    '/api/workout-plans': {
      get: { summary: 'List workout plans (scoped by role)', responses: ok('Plans') },
      post: { summary: 'Coach/Admin: create plan with nested days/exercises', requestBody: body('WorkoutPlan'), responses: ok('Created') },
    },
    '/api/workout-plans/{id}': {
      get: { summary: 'Get plan', responses: ok('Plan') },
      patch: { summary: 'Update plan (days replace the tree)', responses: ok('Updated') },
      delete: { summary: 'Delete plan', responses: ok('Deleted') },
    },
    '/api/nutrition-plans': {
      get: { summary: 'List nutrition plans (scoped by role)', responses: ok('Plans') },
      post: { summary: 'Coach/Admin: create plan with nested meals/foods', requestBody: body('NutritionPlan'), responses: ok('Created') },
    },
    '/api/nutrition-plans/{id}': {
      get: { summary: 'Get plan', responses: ok('Plan') },
      patch: { summary: 'Update plan', responses: ok('Updated') },
      delete: { summary: 'Delete plan', responses: ok('Deleted') },
    },
    '/api/check-ins': {
      get: { summary: 'List check-ins', responses: ok('Check-ins') },
      post: { summary: 'Trainee: create weekly check-in', requestBody: body('CheckIn'), responses: ok('Created') },
    },
    '/api/check-ins/{id}/feedback': { post: { summary: 'Coach: add feedback to a check-in', responses: ok('Updated') } },
    '/api/progress-photos': {
      get: { summary: 'List progress photos', responses: ok('Photos') },
      post: { summary: 'Trainee: add progress photo (URL)', responses: ok('Created') },
    },
    '/api/progress-photos/upload': { post: { summary: 'Trainee: upload progress photo file (multipart, field: photo)', responses: ok('Created') } },
    '/api/conversations': {
      get: { summary: 'My conversations', responses: ok('Conversations') },
      post: { summary: 'Create/get conversation', responses: ok('Conversation') },
    },
    '/api/conversations/{id}/messages': {
      get: { summary: 'Messages (marks others as read)', responses: ok('Messages') },
      post: { summary: 'Send a message', responses: ok('Sent') },
    },
    '/api/notifications': {
      get: { summary: 'My notifications', responses: ok('Notifications') },
      post: { summary: 'Admin: create notification', responses: ok('Created') },
    },
    '/api/notifications/{id}/read': { patch: { summary: 'Mark notification read', responses: ok('OK') } },
    '/api/contact': {
      get: { summary: 'Admin: list contact messages', responses: ok('Messages') },
      post: { summary: 'Public: send a contact message', security: [], requestBody: body('ContactMessage'), responses: ok('Created') },
    },
    '/api/blog': {
      get: { summary: 'Public published posts', security: [], responses: ok('Page') },
      post: { summary: 'Staff: create post', requestBody: body('BlogPost'), responses: ok('Created') },
    },
    '/api/blog/{slug}': { get: { summary: 'Post by slug (increments views)', security: [], responses: ok('Post') } },
    '/api/stories': { get: { summary: 'Public success stories', security: [], responses: ok('Stories') } },
    '/api/achievements': { get: { summary: 'Achievement catalog', security: [], responses: ok('Achievements') } },
    '/api/achievements/mine': { get: { summary: 'My earned achievements', responses: ok('Achievements') } },
    '/api/settings': {
      get: { summary: 'Public platform settings', security: [], responses: ok('Settings') },
      put: { summary: 'Admin: upsert settings (key/value object)', responses: ok('Updated') },
    },
    '/api/admin/stats': { get: { summary: 'Admin dashboard stats (revenue = CONFIRMED payments only)', responses: ok('Stats') } },
    '/api/coach/analytics': { get: { summary: 'Coach analytics', responses: ok('Analytics') } },
    '/api/coach/revenue': { get: { summary: 'Coach revenue (confirmed payments of his trainees)', responses: ok('Revenue') } },
  },
};
