import type { ConsentNotice } from '@nearby/contracts';

/**
 * What people agree to when they join. DRAFT: the wording awaits legal review (L2 and L5 in
 * docs/legal/requirements.md), and production refuses to start with a draft.
 *
 * Any change to the text needs a new version, because each consent records the version shown.
 * Location is not here: it is asked for separately, when someone first switches on Nearby Mode.
 */
export const CONSENT_NOTICE: ConsentNotice = {
  version: '2026-12-28.3-draft',
  purpose: 'core_service',
  title: 'Your information',
  intro: 'To give you an account, Nearby needs to use the information below.',
  items: [
    { data: 'Mobile number', reason: 'To sign you in. Other people never see it.' },
    {
      data: 'Date of birth',
      reason: 'To check that you are 18 or older. Other people see only your age.',
    },
    {
      data: 'Name, gender, and anything you add about yourself',
      reason: 'To make your profile, which people you could meet can see.',
    },
    {
      data: 'Photos',
      reason:
        'To show on your profile. We remove the hidden location, and our team checks each photo before others can see it.',
    },
    {
      data: 'Your interests, and who you want to meet',
      reason:
        'To suggest people who fit, in both directions. Others see only what you have in common.',
    },
    { data: 'Devices you sign in on', reason: 'To let you see them and sign them out.' },
  ],
  withdrawal:
    'You can withdraw this at any time in Profile, under Privacy. You cannot use Nearby without it. We ask separately before using your location.',
};
