import { phoneSchema } from '@nearby/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { CodeScreen } from '@/features/auth/code-screen';

export default function CodeRoute() {
  const params = useLocalSearchParams<{ phone?: string; wait?: string }>();
  const phone = phoneSchema.safeParse(params.phone);
  if (!phone.success) return <Redirect href="/phone" />;
  return <CodeScreen phone={phone.data} resendAfterSeconds={Number(params.wait) || 0} />;
}
