import { useRouter } from 'expo-router';
import { Alert } from 'react-native';
import { useBlock } from './api';

interface Target {
  userId: string;
  name: string;
  /** Runs after the person was blocked, for example to leave their profile. */
  onBlocked?: () => void;
}

/** Block and report, at most two taps away wherever a person is shown. */
export function usePersonMenu(): (target: Target) => void {
  const router = useRouter();
  const block = useBlock();

  const confirmBlock = ({ userId, name, onBlocked }: Target) => {
    Alert.alert(`Block ${name}?`, 'You won’t see each other again. We don’t tell them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          block.mutate(userId, {
            onSuccess: onBlocked,
            onError: (error) => {
              Alert.alert(`${name} is not blocked yet`, error.message);
            },
          });
        },
      },
    ]);
  };
  return (target) => {
    Alert.alert(target.name, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          confirmBlock(target);
        },
      },
      {
        text: 'Report',
        onPress: () => {
          router.push({
            pathname: '/report',
            params: { userId: target.userId, name: target.name },
          });
        },
      },
    ]);
  };
}
