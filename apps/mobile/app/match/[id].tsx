import { Redirect, useLocalSearchParams } from 'expo-router';
import { PersonScreen } from '@/features/matching/person-screen';

export default function MatchRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <PersonScreen matchId={id} /> : <Redirect href="/matches" />;
}
