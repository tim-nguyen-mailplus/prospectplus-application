import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '../src/lib/firebase-admin';
import { SURVEY_PRESET_TEMPLATES } from '../src/lib/survey-types';

async function main() {
  const template = SURVEY_PRESET_TEMPLATES.find((t) => t.id === 'securecash-participation');
  if (!template) {
    throw new Error('SecureCash survey template not found in SURVEY_PRESET_TEMPLATES.');
  }

  const db = getFirestore(adminApp);
  const docRef = db.collection('surveys').doc('securecash-participation');
  const existing = await docRef.get();
  const now = new Date().toISOString();

  if (existing.exists) {
    await docRef.update({
      title: template.title,
      description: template.description,
      targetAudience: template.targetAudience,
      pages: template.pages || [],
      questions: template.questions,
      thankYouTitle: template.thankYouTitle,
      thankYouMessage: template.thankYouMessage,
      updatedAt: now,
    });
    console.log('Updated existing SecureCash survey:', docRef.id);
  } else {
    await docRef.set({
      title: template.title,
      description: template.description,
      status: 'active',
      targetAudience: template.targetAudience,
      pages: template.pages || [],
      questions: template.questions,
      thankYouTitle: template.thankYouTitle,
      thankYouMessage: template.thankYouMessage,
      allowAnonymous: false,
      logToCrmTimeline: false,
      createdBy: 'system',
      createdByName: 'System',
      createdByRole: 'admin',
      createdAt: now,
      updatedAt: now,
      stats: {
        totalSent: 0,
        totalEmailOpened: 0,
        totalSurveyOpened: 0,
        totalResponses: 0,
      },
    });
    console.log('Created SecureCash survey:', docRef.id);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to seed SecureCash survey:', err);
    process.exit(1);
  });
