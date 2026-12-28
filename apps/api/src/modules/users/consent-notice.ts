import type { ConsentNotice, ConsentPurpose } from '@nearby/contracts';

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

/** Asked when someone first switches on Nearby Mode. Also a DRAFT until L2 is confirmed. */
const LOCATION_NOTICE: ConsentNotice = {
  version: '2026-12-28.1-draft',
  purpose: 'location_discovery',
  title: 'Your approximate area',
  intro:
    'To show you people close by, and to show you to them, Nearby needs to know roughly where you are.',
  items: [
    {
      data: 'A square of about 250 by 250 metres',
      reason:
        'Your phone works out which square you are in and sends only that. Your exact position never leaves your phone.',
    },
    {
      data: 'Only while Nearby Mode is on',
      reason:
        'We delete the square when you switch it off or the time runs out. We keep no history.',
    },
    {
      data: 'What others see',
      reason:
        'Only “very close”, “walking distance” or “wider area”. Never a map, a square or metres.',
    },
    {
      data: 'What could still go wrong',
      reason:
        'Someone determined, who fits your choices, could work out which square you are in while you are visible. Avoid switching Nearby on at home.',
    },
  ],
  withdrawal:
    'You can withdraw this at any time in Profile, under Privacy. Nearby Mode then switches off, and the rest of the app keeps working.',
};

export const CONSENT_NOTICES: Record<ConsentPurpose, ConsentNotice> = {
  core_service: CONSENT_NOTICE,
  location_discovery: LOCATION_NOTICE,
};
