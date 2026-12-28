import { Redirect, useLocalSearchParams } from 'expo-router';
import { ReportScreen } from '@/features/matching/report-screen';

export default function ReportRoute() {
  const { userId, name } = useLocalSearchParams<{ userId?: string; name?: string }>();
  if (!userId || !name) return <Redirect href="/nearby" />;
  return <ReportScreen userId={userId} name={name} />;
}
