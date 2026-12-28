import { useMe } from '@/features/account/api';
import { EmptyTab } from '@/features/home/empty-tab';

export default function NearbyTab() {
  const { data: me } = useMe();
  if (me?.status === 'onboarding') {
    return (
      <EmptyTab
        title="Nearby"
        heading="We’re checking your photos"
        text="Our team looks at every new profile before others can see it. You can use Nearby once a photo is approved."
      />
    );
  }
  return (
    <EmptyTab
      title="Nearby"
      heading="You’re all set"
      text="Nearby Mode isn’t ready yet. This is where you’ll switch it on and see who’s around."
    />
  );
}
