import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();
const hash = (p: string) => bcrypt.hash(p, 12);

async function main() {
  console.log('Seeding SASS-Coach...');

  // ---------- Users ----------
  const admin = await prisma.user.upsert({
    where: { email: 'admin@sass-coach.com' },
    update: {},
    create: {
      email: 'admin@sass-coach.com',
      fullName: 'مدير المنصة',
      passwordHash: await hash('Admin@12345'),
      role: 'SUPER_ADMIN',
      emailVerified: true,
    },
  });

  const coach = await prisma.user.upsert({
    where: { email: 'coach@sass-coach.com' },
    update: {},
    create: {
      email: 'coach@sass-coach.com',
      fullName: 'أحمد المدرب',
      phone: '+966500000001',
      passwordHash: await hash('Coach@12345'),
      role: 'COACH',
      emailVerified: true,
      coachProfile: {
        create: {
          bio: 'مدرب معتمد متخصص في بناء العضلات وحرق الدهون بخبرة 8 سنوات',
          specializations: ['بناء العضلات', 'حرق الدهون', 'تغذية رياضية'],
          certifications: ['ISSA', 'NASM'],
          experienceYears: 8,
          rating: 4.9,
        },
      },
    },
  });

  const trainee1 = await prisma.user.upsert({
    where: { email: 'trainee1@sass-coach.com' },
    update: {},
    create: {
      email: 'trainee1@sass-coach.com',
      fullName: 'محمد العتيبي',
      phone: '+966500000002',
      passwordHash: await hash('Trainee@12345'),
      role: 'TRAINEE',
      emailVerified: true,
      traineeProfile: {
        create: {
          age: 28, gender: 'MALE', country: 'السعودية', city: 'الرياض',
          currentWeight: 95, targetWeight: 80, height: 178, bodyFatPercentage: 28,
          goal: 'FAT_LOSS', activityLevel: 'MODERATE',
          workplace: 'office', sleepHours: 7, mealsPerDay: 3, waterLiters: 2,
          currentlyTraining: true, trainingYears: 1, trainingLocation: 'gym',
          availableEquipment: ['أثقال حرة', 'أجهزة'],
          coachId: coach.id, startDate: new Date(),
        },
      },
    },
  });

  const trainee2 = await prisma.user.upsert({
    where: { email: 'trainee2@sass-coach.com' },
    update: {},
    create: {
      email: 'trainee2@sass-coach.com',
      fullName: 'سارة خالد',
      phone: '+966500000003',
      passwordHash: await hash('Trainee@12345'),
      role: 'TRAINEE',
      emailVerified: true,
      traineeProfile: {
        create: {
          age: 25, gender: 'FEMALE', country: 'السعودية', city: 'جدة',
          currentWeight: 72, targetWeight: 62, height: 165, bodyFatPercentage: 30,
          goal: 'BODY_RECOMPOSITION', activityLevel: 'LIGHT',
          workplace: 'home', sleepHours: 8, mealsPerDay: 3, waterLiters: 1.5,
          currentlyTraining: false, trainingLocation: 'home',
          availableEquipment: ['أربطة مقاومة'],
          coachId: coach.id, startDate: new Date(),
        },
      },
    },
  });

  // ---------- Ensure profiles exist ----------
  // The user upserts above only create nested profiles when the user itself is
  // created. These upserts (keyed on the unique userId) make the seed fully
  // idempotent and self-healing: if a previous run created a user but stopped
  // before its profile, a re-run completes it instead of skipping or failing.
  await prisma.coachProfile.upsert({
    where: { userId: coach.id },
    update: {},
    create: {
      userId: coach.id,
      bio: 'مدرب معتمد متخصص في بناء العضلات وحرق الدهون بخبرة 8 سنوات',
      specializations: ['بناء العضلات', 'حرق الدهون', 'تغذية رياضية'],
      certifications: ['ISSA', 'NASM'],
      experienceYears: 8,
      rating: 4.9,
    },
  });

  await prisma.traineeProfile.upsert({
    where: { userId: trainee1.id },
    update: {},
    create: {
      userId: trainee1.id,
      age: 28, gender: 'MALE', country: 'السعودية', city: 'الرياض',
      currentWeight: 95, targetWeight: 80, height: 178, bodyFatPercentage: 28,
      goal: 'FAT_LOSS', activityLevel: 'MODERATE',
      workplace: 'office', sleepHours: 7, mealsPerDay: 3, waterLiters: 2,
      currentlyTraining: true, trainingYears: 1, trainingLocation: 'gym',
      availableEquipment: ['أثقال حرة', 'أجهزة'],
      coachId: coach.id, startDate: new Date(),
    },
  });

  await prisma.traineeProfile.upsert({
    where: { userId: trainee2.id },
    update: {},
    create: {
      userId: trainee2.id,
      age: 25, gender: 'FEMALE', country: 'السعودية', city: 'جدة',
      currentWeight: 72, targetWeight: 62, height: 165, bodyFatPercentage: 30,
      goal: 'BODY_RECOMPOSITION', activityLevel: 'LIGHT',
      workplace: 'home', sleepHours: 8, mealsPerDay: 3, waterLiters: 1.5,
      currentlyTraining: false, trainingLocation: 'home',
      availableEquipment: ['أربطة مقاومة'],
      coachId: coach.id, startDate: new Date(),
    },
  });

  // ---------- Packages ----------
  const packagesData = [
    {
      name: 'الأساسية', slug: 'basic', price: 299, durationMonths: 1, sortOrder: 1,
      description: 'مثالية للبداية وتجربة البرنامج',
      // NOTE: no «متابعة أسبوعية» bullet here — weekly check-ins are OFF for
      // الأساسية (no weeklyFollowUp marker); the bullet was removed
      // 2026-12-25 so clients don't pay expecting a feature they won't get.
      features: ['نظام غذائي مخصص', 'برنامج تدريبي أساسي', 'مراسلة عبر التطبيق', 'تعديل شهري واحد'],
      isPopular: false,
    },
    {
      name: 'الاحترافية', slug: 'pro', price: 499, durationMonths: 1, sortOrder: 2,
      description: 'الأكثر شيوعاً - مثالية للنتائج السريعة',
      // NOTE: 'weeklyFollowUp' is a machine-readable marker (not a display
      // bullet) — the check-in gate reads it from features[]. This upsert
      // overwrites features on every seed/deploy, so the marker MUST live
      // here or every deploy silently disables weekly check-ins again.
      features: ['نظام غذائي مخصص متكامل', 'برنامج تدريبي احترافي', 'متابعة أسبوعية', 'تحليل صور التقدم', 'مراسلة مباشرة مع المدرب', 'تعديلات غير محدودة', 'قياسات تفصيلية', 'weeklyFollowUp'],
      isPopular: true,
    },
    {
      name: 'النخبة', slug: 'elite', price: 799, durationMonths: 1, sortOrder: 3,
      description: 'للمحترفين والرياضيين الجادين',
      features: ['كل مزايا الاحترافية', 'استشارات تغذية أسبوعية', 'برنامج تدريب متقدم', 'دعم 7 أيام 24 ساعة', 'مكالمات مرئية أسبوعية', 'تتبع الماكرو التفصيلي', 'weeklyFollowUp'],
      isPopular: false,
    },
  ];
  const pkgs: Record<string, any> = {};
  for (const p of packagesData) {
    pkgs[p.slug] = await prisma.package.upsert({
      where: { slug: p.slug },
      update: { name: p.name, price: p.price, features: p.features, isPopular: p.isPopular, currency: 'EGP' },
      create: { ...p, currency: 'EGP' },
    });
  }

  // ---------- Coupon ----------
  await prisma.coupon.upsert({
    where: { code: 'WELCOME10' },
    update: {},
    create: { code: 'WELCOME10', type: 'PERCENTAGE', value: 10, maxUses: 100, isActive: true },
  });

  // ---------- Subscription + payment for trainee1 ----------
  // The payment below represents an ADMIN-CONFIRMED manual payment (provider: "manual").
  // The API never confirms payments automatically.
  const existingSub = await prisma.subscription.findFirst({ where: { traineeId: trainee1.id } });
  if (!existingSub) {
    const start = new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    const sub = await prisma.subscription.create({
      data: { traineeId: trainee1.id, packageId: pkgs['pro'].id, status: 'ACTIVE', startDate: start, endDate: end },
    });
    await prisma.payment.create({
      data: {
        traineeId: trainee1.id, subscriptionId: sub.id, amount: pkgs['pro'].price,
        currency: 'EGP', status: 'CONFIRMED', method: 'bank_transfer', provider: 'manual',
        confirmedAt: new Date(),
      },
    });
  }
  const existingSub2 = await prisma.subscription.findFirst({ where: { traineeId: trainee2.id } });
  if (!existingSub2) {
    const sub2 = await prisma.subscription.create({
      data: { traineeId: trainee2.id, packageId: pkgs['basic'].id, status: 'PENDING' },
    });
    await prisma.payment.create({
      data: {
        traineeId: trainee2.id, subscriptionId: sub2.id, amount: pkgs['basic'].price,
        currency: 'EGP', status: 'PENDING',
      },
    });
  }

  // ---------- Workout plan ----------
  const existingPlan = await prisma.workoutPlan.findFirst({ where: { traineeId: trainee1.id } });
  if (!existingPlan) {
    await prisma.workoutPlan.create({
      data: {
        traineeId: trainee1.id, coachId: coach.id,
        title: 'برنامج حرق الدهون — المرحلة الأولى',
        description: 'برنامج 4 أيام أسبوعياً يركز على التمارين المركبة',
        daysPerWeek: 4, status: 'ACTIVE', startDate: new Date(),
        days: {
          create: [
            {
              dayNumber: 1, weekNumber: 1, name: 'اليوم الأول', focus: 'صدر + ترايسبس',
              exercises: {
                create: [
                  { name: 'ضغط صدر بالبار', sets: 4, reps: '10', restSeconds: 90, muscleGroups: ['صدر'] },
                  { name: 'ضغط صدر دمبل مائل', sets: 3, reps: '12', restSeconds: 60, muscleGroups: ['صدر'] },
                  { name: 'ترايسبس بالحبل', sets: 3, reps: '12', restSeconds: 60, muscleGroups: ['ترايسبس'] },
                ],
              },
            },
            {
              dayNumber: 2, weekNumber: 1, name: 'اليوم الثاني', focus: 'ظهر + بايسبس',
              exercises: {
                create: [
                  { name: 'سحب علوي واسع', sets: 4, reps: '10', restSeconds: 90, muscleGroups: ['ظهر'] },
                  { name: 'تجديف بالبار', sets: 3, reps: '10', restSeconds: 60, muscleGroups: ['ظهر'] },
                  { name: 'بايسبس دمبل', sets: 3, reps: '12', restSeconds: 60, muscleGroups: ['بايسبس'] },
                ],
              },
            },
          ],
        },
      },
    });
  }

  // ---------- Nutrition plan ----------
  const existingNutrition = await prisma.nutritionPlan.findFirst({ where: { traineeId: trainee1.id } });
  if (!existingNutrition) {
    await prisma.nutritionPlan.create({
      data: {
        traineeId: trainee1.id, coachId: coach.id,
        title: 'خطة غذائية لحرق الدهون',
        description: 'عجز سعرات معتدل مع بروتين مرتفع للحفاظ على العضلات',
        totalCalories: 2200, proteinG: 180, carbsG: 200, fatsG: 70, status: 'ACTIVE', startDate: new Date(),
        meals: {
          create: [
            {
              name: 'الفطور', time: '07:00', calories: 550, proteinG: 45, carbsG: 50, fatsG: 18, sortOrder: 1,
              foods: {
                create: [
                  { name: 'بيض مسلوق', quantity: 3, unit: 'حبة', calories: 210, proteinG: 18, carbsG: 2, fatsG: 15 },
                  { name: 'شوفان', quantity: 60, unit: 'g', calories: 230, proteinG: 8, carbsG: 40, fatsG: 4 },
                ],
              },
            },
            {
              name: 'الغداء', time: '13:00', calories: 750, proteinG: 60, carbsG: 70, fatsG: 22, sortOrder: 2,
              foods: {
                create: [
                  { name: 'صدر دجاج مشوي', quantity: 200, unit: 'g', calories: 330, proteinG: 62, carbsG: 0, fatsG: 7 },
                  { name: 'أرز أبيض', quantity: 200, unit: 'g', calories: 260, proteinG: 5, carbsG: 56, fatsG: 1 },
                ],
              },
            },
          ],
        },
      },
    });
  }

  // ---------- Check-in ----------
  const existingCheckIn = await prisma.checkIn.findFirst({ where: { traineeId: trainee1.id } });
  if (!existingCheckIn) {
    await prisma.checkIn.create({
      data: {
        traineeId: trainee1.id, coachId: coach.id, weekNumber: 1, weight: 93.5, bodyFat: 27,
        measurements: { chest: 104, waist: 98, hips: 106, arm: 36, thigh: 60 },
        notes: 'أسبوع أول جيد، الالتزام عالٍ',
        coachFeedback: 'بداية ممتازة، استمر',
      },
    });
  }

  // ---------- Blog ----------
  await prisma.blogPost.upsert({
    where: { slug: 'how-to-burn-fat-scientifically' },
    update: {},
    create: {
      title: 'كيف تحرق الدهون بشكل علمي وصحيح',
      slug: 'how-to-burn-fat-scientifically',
      excerpt: 'دليل شامل لحرق الدهون بطريقة علمية تضمن الحفاظ على العضلات.',
      content: 'حرق الدهون يعتمد أساساً على عجز السعرات الحرارية مع بروتين كافٍ وتمارين مقاومة منتظمة...',
      category: 'التغذية',
      tags: ['حرق دهون', 'تغذية'],
      authorId: coach.id,
      isPublished: true,
      publishedAt: new Date(),
    },
  });

  // ---------- Achievements ----------
  const achievements = [
    { title: 'البداية القوية', description: 'أكمل أول أسبوع من البرنامج', icon: 'flame', type: 'first_week', conditionValue: 1, points: 50 },
    { title: 'أول 5 كيلو', description: 'اخسر أول 5 كجم من وزنك', icon: 'trophy', type: 'weight_loss_kg', conditionValue: 5, points: 100 },
    { title: 'الملتزم', description: 'أرسل 4 متابعات أسبوعية متتالية', icon: 'medal', type: 'checkin_streak', conditionValue: 4, points: 150 },
    { title: 'عشرة كيلو نزول', description: 'اخسر 10 كجم من وزنك', icon: 'trophy', type: 'weight_loss_kg', conditionValue: 10, points: 250 },
    { title: 'ثماني متابعات', description: 'أكمل 8 متابعات أسبوعية في المجمل', icon: 'star', type: 'checkins_total', conditionValue: 8, points: 200 },
    { title: 'أول 5 كيلو زيادة', description: 'اكتسب 5 كجم من الكتلة العضلية', icon: 'medal', type: 'weight_gain_kg', conditionValue: 5, points: 100 },
  ];
  for (const a of achievements) {
    const found = await prisma.achievement.findFirst({ where: { title: a.title } });
    if (!found) await prisma.achievement.create({ data: a });
    else await prisma.achievement.update({ where: { id: found.id }, data: a });
  }

  // ---------- Success story ----------
  const story = await prisma.successStory.findFirst({ where: { clientName: 'محمد العتيبي' } });
  if (!story) {
    await prisma.successStory.create({
      data: {
        traineeId: trainee1.id, clientName: 'محمد العتيبي',
        beforePhoto: 'https://images.pexels.com/photos/841130/pexels-photo-841130.jpeg?auto=compress&cs=tinysrgb&w=800',
        afterPhoto: 'https://images.pexels.com/photos/1229356/pexels-photo-1229356.jpeg?auto=compress&cs=tinysrgb&w=800',
        beforeWeight: 95, afterWeight: 86, durationWeeks: 8,
        story: 'خسرت 9 كيلو في 8 أسابيع مع متابعة أسبوعية وخطة مخصصة.',
        goal: 'حرق الدهون', isFeatured: true, isPublished: true,
      },
    });
  }

  // ---------- Settings ----------
  const settings: Record<string, unknown> = {
    platformName: 'SASS-Coach',
    supportEmail: 'info@sass-coach.com',
    currency: 'EGP',
    maintenanceMode: false,
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.platformSetting.upsert({
      where: { key },
      update: {},
      create: { key, value: value as any },
    });
  }

  // ── Library replacement (Ahmed's order, Dec 2026): purge the wger import
  // and sync the exercise library from Ahmed's own Arabic exercise library
  // (bundled snapshot: prisma/data/ahmed-library.json, taken from the live
  // library platform API). One-time + idempotent: the purge only removes
  // wger rows, and the import creates only exercises whose image URL is not
  // already present — later deploys and panel edits are never disturbed.
  const ahmedLibrary: { nameAr: string; nameEn: string; muscleGroup: string; imageUrl: string }[] =
    JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'ahmed-library.json'), 'utf8'));
  const purged = await prisma.libraryExercise.deleteMany({ where: { wgerId: { not: null } } });
  if (purged.count) console.log(`  Library: purged ${purged.count} wger exercises.`);
  let imported = 0;
  for (const ex of ahmedLibrary) {
    const exists = await prisma.libraryExercise.findFirst({ where: { imageStartUrl: ex.imageUrl } });
    if (!exists) {
      await prisma.libraryExercise.create({
        data: { nameAr: ex.nameAr, nameEn: ex.nameEn, muscleGroup: ex.muscleGroup, imageStartUrl: ex.imageUrl },
      });
      imported++;
    }
  }
  if (imported) console.log(`  Library: imported ${imported} exercises from Ahmed's Arabic library.`);

  console.log('Seed complete.');
  console.log('  Super Admin: admin@sass-coach.com / Admin@12345');
  console.log('  Coach:       coach@sass-coach.com / Coach@12345');
  console.log('  Trainees:    trainee1@sass-coach.com, trainee2@sass-coach.com / Trainee@12345');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
