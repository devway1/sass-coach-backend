export class AppError extends Error {
  statusCode: number;
  code?: string;
  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const badRequest = (msg = 'طلب غير صالح') => new AppError(400, msg);
export const unauthorized = (msg = 'غير مصرح — يرجى تسجيل الدخول') => new AppError(401, msg);
export const forbidden = (msg = 'ليس لديك صلاحية للقيام بهذا الإجراء') => new AppError(403, msg);
export const notFound = (msg = 'العنصر غير موجود') => new AppError(404, msg);
export const conflict = (msg = 'يوجد تعارض في البيانات') => new AppError(409, msg);
