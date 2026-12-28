import { Redirect, useLocalSearchParams } from 'expo-router';
import { ChatScreen } from '@/features/chat/chat-screen';

export default function ChatRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <ChatScreen matchId={id} /> : <Redirect href="/matches" />;
}
