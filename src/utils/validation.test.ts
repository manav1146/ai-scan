import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDepartmentDistribution,
  buildSemesterDistribution,
  filterLogsByRange,
  filterStudents,
  matchesStudentQuery,
  validateDepartmentInput,
  validateImageFile,
  validatePhotoUrl,
  validateStudentCsvRows,
  validateStudentInput,
  validateStudentPhotoFile,
} from './validation';
import type { DepartmentRecord, IdentificationLogRecord, StudentRecord } from '../types/models';

const sampleDepartments: DepartmentRecord[] = [
  {
    departmentId: 'dept-cs',
    departmentName: 'Computer Science',
    departmentCode: 'CS',
    description: 'Computing programs',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    departmentId: 'dept-ee',
    departmentName: 'Electrical Engineering',
    departmentCode: 'EE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const sampleStudents: StudentRecord[] = [
  {
    enrollmentNumber: 'CS2026001',
    fullName: 'Aarav Patel',
    departmentId: 'dept-cs',
    departmentName: 'Computer Science',
    course: 'B.Tech CS',
    semester: 'Semester 4',
    status: 'Active',
    biometricConsent: true,
    faceTemplateStatus: 'Pending Provider',
    createdBy: 'admin-1',
    createdAt: '2026-01-10T00:00:00.000Z',
    updatedAt: '2026-01-10T00:00:00.000Z',
  },
  {
    enrollmentNumber: 'EE2026002',
    fullName: 'Maya Desai',
    departmentId: 'dept-ee',
    departmentName: 'Electrical Engineering',
    course: 'B.Tech EE',
    semester: 'Semester 2',
    status: 'Active',
    biometricConsent: false,
    faceTemplateStatus: 'Not Enrolled',
    createdBy: 'admin-1',
    createdAt: '2026-01-12T00:00:00.000Z',
    updatedAt: '2026-01-12T00:00:00.000Z',
  },
];

test('validateDepartmentInput rejects duplicate codes and accepts valid input', () => {
  const dup = validateDepartmentInput(
    { departmentName: 'Cyber Security', departmentCode: 'CS' },
    sampleDepartments
  );
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.departmentCode);

  const ok = validateDepartmentInput(
    { departmentName: 'Mechanical Engineering', departmentCode: 'ME' },
    sampleDepartments
  );
  assert.equal(ok.valid, true);
});

test('validateStudentInput catches duplicate enrollment numbers and missing department', () => {
  const dup = validateStudentInput(
    {
      enrollmentNumber: 'cs2026001',
      fullName: 'Duplicate Name',
      departmentId: 'dept-cs',
      course: 'B.Tech CS',
      semester: 'Semester 4',
      status: 'Active',
      biometricConsent: false,
    },
    sampleStudents,
    sampleDepartments
  );
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.enrollmentNumber);

  const badDept = validateStudentInput(
    {
      enrollmentNumber: 'ME2026010',
      fullName: 'Riya Shah',
      departmentId: 'missing',
      course: 'B.Tech ME',
      semester: 'Semester 1',
      status: 'Active',
      biometricConsent: true,
    },
    sampleStudents,
    sampleDepartments
  );
  assert.equal(badDept.valid, false);
  assert.ok(badDept.errors.departmentId);
});

test('validateImageFile enforces format and size bounds', () => {
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 1024 }).valid, true);
  assert.equal(validateImageFile({ type: 'image/png', size: 1024 }).valid, true);
  assert.equal(validateImageFile({ type: 'image/gif', size: 1024 }).valid, false);
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 6 * 1024 * 1024 }).valid, false);
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 0 }).valid, false);
});

test('validateStudentPhotoFile accepts JPG, JPEG, PNG, WEBP and mobile empty-MIME fallback', () => {
  assert.equal(validateStudentPhotoFile({ type: 'image/jpeg', size: 2048, name: 'photo.jpg' }).valid, true);
  assert.equal(validateStudentPhotoFile({ type: 'image/jpg', size: 2048, name: 'photo.jpeg' }).valid, true);
  assert.equal(validateStudentPhotoFile({ type: 'image/png', size: 2048, name: 'photo.png' }).valid, true);
  assert.equal(validateStudentPhotoFile({ type: 'image/webp', size: 2048, name: 'photo.webp' }).valid, true);
  assert.equal(validateStudentPhotoFile({ type: '', size: 2048, name: 'camera.WEBP' }).valid, true);
  assert.equal(validateStudentPhotoFile({ type: 'image/gif', size: 2048, name: 'anim.gif' }).valid, false);
  assert.equal(validateStudentPhotoFile({ type: 'application/pdf', size: 2048, name: 'id.pdf' }).valid, false);
  assert.equal(validateStudentPhotoFile({ type: 'image/webp', size: 6 * 1024 * 1024, name: 'big.webp' }).valid, false);
  assert.equal(validateStudentPhotoFile({ type: 'image/png', size: 0, name: 'empty.png' }).valid, false);
});

test('validatePhotoUrl permits permanent links and blocks temporary or unsafe schemes', () => {
  assert.equal(validatePhotoUrl('').valid, true);
  assert.equal(validatePhotoUrl('https://college.edu/photos/student.jpg').valid, true);
  assert.equal(validatePhotoUrl('http://localhost:3000/api/student-photos/abc.jpg').valid, true);
  assert.equal(validatePhotoUrl('/assets/aistudio/Passport_Photo1_ce975c78.png').valid, true);
  assert.equal(validatePhotoUrl('/api/student-photos/260441050-123-abcd.jpg').valid, true);
  assert.equal(validatePhotoUrl('/api/student-photos/../secret.json').valid, false);
  assert.equal(validatePhotoUrl('blob:https://example.com/1234').valid, false);
  assert.equal(validatePhotoUrl('data:image/png;base64,AAAA').valid, false);
  assert.equal(validatePhotoUrl('javascript:alert(1)').valid, false);
  assert.equal(validatePhotoUrl('not-a-url').valid, false);
});

test('filterStudents matches enrollment, name, department, and semester filters', () => {
  const byEnrollment = filterStudents(sampleStudents, {
    query: 'CS2026',
    departmentId: '',
    semester: '',
    course: '',
    status: '',
  });
  assert.equal(byEnrollment.length, 1);
  assert.equal(byEnrollment[0].enrollmentNumber, 'CS2026001');

  const byDept = filterStudents(sampleStudents, {
    query: '',
    departmentId: 'dept-ee',
    semester: 'Semester 2',
    course: '',
    status: 'Active',
  });
  assert.equal(byDept.length, 1);
  assert.equal(byDept[0].fullName, 'Maya Desai');
});

test('validateStudentCsvRows flags missing headers, duplicates, and unknown departments', () => {
  const missing = validateStudentCsvRows(
    ['enrollmentNumber', 'fullName'],
    [],
    sampleDepartments,
    sampleStudents
  );
  assert.ok(missing.missingHeaders.includes('departmentCode'));

  const res = validateStudentCsvRows(
    ['enrollmentNumber', 'fullName', 'departmentCode', 'course', 'semester'],
    [
      {
        enrollmentNumber: 'CS2026099',
        fullName: 'Dev Verma',
        departmentCode: 'CS',
        course: 'B.Tech CS',
        semester: 'Semester 4',
      },
      {
        enrollmentNumber: 'CS2026001',
        fullName: 'Existing Student',
        departmentCode: 'CS',
        course: 'B.Tech CS',
        semester: 'Semester 4',
      },
      {
        enrollmentNumber: 'CS2026099',
        fullName: 'CSV Duplicate',
        departmentCode: 'CS',
        course: 'B.Tech CS',
        semester: 'Semester 4',
      },
      {
        enrollmentNumber: 'XX2026001',
        fullName: 'Bad Dept',
        departmentCode: 'ZZZ',
        course: 'B.Sc',
        semester: 'Semester 1',
      },
    ],
    sampleDepartments,
    sampleStudents
  );

  assert.equal(res.missingHeaders.length, 0);
  assert.equal(res.results[0].valid, true);
  assert.equal(res.results[1].valid, false);
  assert.equal(res.results[2].valid, false);
  assert.equal(res.results[3].valid, false);
});

test('filterLogsByRange and distributions compute accurately', () => {
  const now = new Date('2026-06-15T12:00:00.000Z').getTime();
  const logs: IdentificationLogRecord[] = [
    {
      logId: 'l1',
      searchedBy: 'u1',
      searchedByName: 'Officer',
      searchDate: '2026-06-15T09:00:00.000Z',
      searchMethod: 'enrollment',
      resultStatus: 'MATCH_FOUND',
      processingStatus: 'COMPLETED',
    },
    {
      logId: 'l2',
      searchedBy: 'u1',
      searchedByName: 'Officer',
      searchDate: '2026-06-10T09:00:00.000Z',
      searchMethod: 'gallery',
      resultStatus: 'NO_FACE_DETECTED',
      processingStatus: 'FAILED',
    },
    {
      logId: 'l3',
      searchedBy: 'u1',
      searchedByName: 'Officer',
      searchDate: '2026-04-01T09:00:00.000Z',
      searchMethod: 'camera',
      resultStatus: 'PROVIDER_NOT_CONFIGURED',
      processingStatus: 'PROVIDER_REQUIRED',
    },
  ];

  assert.equal(filterLogsByRange(logs, 'today', now).length, 1);
  assert.equal(filterLogsByRange(logs, '7d', now).length, 2);
  assert.equal(filterLogsByRange(logs, '30d', now).length, 2);
  assert.equal(filterLogsByRange(logs, 'all', now).length, 3);

  const deptDist = buildDepartmentDistribution(sampleDepartments, sampleStudents);
  assert.equal(deptDist[0].count, 1);
  assert.equal(buildSemesterDistribution(sampleStudents).length, 2);
});

test('matchesStudentQuery matches Manav Solanki across all five required search methods', () => {
  const manav: StudentRecord = {
    enrollmentNumber: '260441050',
    fullName: 'Manav Solanki',
    rollNumber: '42',
    profilePhotoUrl: '/assets/aistudio/Passport_Photo1_ce975c78.png',
    departmentId: 'dept-mca',
    departmentName: 'MCA',
    course: 'Master of Computer Applications',
    semester: '2',
    status: 'Active',
    biometricConsent: false,
    faceTemplateStatus: 'Not Enrolled',
    createdBy: 'admin-1',
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z',
  };

  for (const query of ['Manav Solanki', '260441050', '42', 'MCA', '2', 'Semester 2']) {
    assert.equal(matchesStudentQuery(manav, query), true, `Expected query "${query}" to match`);
  }
  assert.equal(matchesStudentQuery(manav, 'CS2026999'), false);
  assert.equal(matchesStudentQuery(manav, '99'), false);
});

