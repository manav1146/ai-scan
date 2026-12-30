/**
 * Standalone Firestore + Storage Seed Script for Manav Solanki (MCA)
 *
 * Run locally on a machine with Firebase Admin IAM credentials (NOT inside
 * Google-hosted Starter Tier containers):
 *
 *   npm install firebase-admin
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json \
 *     npx tsx scripts/seed-manav-solanki.ts
 *
 * This script:
 *   1. Reuses or creates departments/dept-mca (MCA, active).
 *   2. Uploads public/assets/aistudio/Passport_Photo1_ce975c78.png to
 *      private Firebase Storage at students/260441050/profile.png (if bucket set).
 *   3. Inserts/updates students/260441050 with NO fabricated personal fields.
 *   4. Keeps faceTemplateStatus = "Not Enrolled" (photo upload != face template).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const admin = require('firebase-admin');
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8')
);

admin.initializeApp({
  projectId: firebaseConfig.projectId,
  storageBucket: firebaseConfig.storageBucket,
});

const db = admin.firestore();
if (firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)') {
  db.settings({ databaseId: firebaseConfig.firestoreDatabaseId });
}

async function run() {
  const deptRef = db.collection('departments').doc('dept-mca');
  const existingDept = await deptRef.get();
  if (!existingDept.exists) {
    await deptRef.set({
      departmentId: 'dept-mca',
      departmentName: 'MCA',
      departmentCode: 'MCA',
      courseName: 'Master of Computer Applications',
      description: 'Master of Computer Applications program',
      isActive: true,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log('Created department: departments/dept-mca');
  } else {
    console.log('Reused existing department: departments/dept-mca');
  }

  let profilePhotoUrl = '/assets/aistudio/Passport_Photo1_ce975c78.png';
  const localPhoto = path.resolve('public/assets/aistudio/Passport_Photo1_ce975c78.png');
  if (fs.existsSync(localPhoto) && firebaseConfig.storageBucket) {
    const bucket = admin.storage().bucket(firebaseConfig.storageBucket);
    const destPath = 'students/260441050/profile.png';
    await bucket.upload(localPhoto, {
      destination: destPath,
      metadata: { contentType: 'image/png' },
    });
    profilePhotoUrl = `gs://${firebaseConfig.storageBucket}/${destPath}`;
    console.log(`Uploaded profile photo to Firebase Storage: ${profilePhotoUrl}`);
  }

  const studentRef = db.collection('students').doc('260441050');
  await studentRef.set(
    {
      enrollmentNumber: '260441050',
      fullName: 'Manav Solanki',
      rollNumber: '42',
      profilePhotoUrl,
      departmentId: 'dept-mca',
      departmentName: 'MCA',
      course: 'Master of Computer Applications',
      semester: '2',
      status: 'Active',
      biometricConsent: false,
      faceTemplateStatus: 'Not Enrolled',
      createdBy: 'seed-script',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log('Saved student record: students/260441050 (Manav Solanki)');
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
