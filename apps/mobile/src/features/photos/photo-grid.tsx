import Ionicons from '@expo/vector-icons/Ionicons';
import { type MyPhoto, type PhotoRejection, PHOTOS_MAX } from '@nearby/contracts';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, spacing, useTheme } from '@/theme';
import { useAddPhotos, useOrderPhotos, usePhotos, useRemovePhoto } from './api';

const STATE_LABEL = {
  uploading: 'Sending',
  processing: 'Preparing',
  in_review: 'In review',
  approved: undefined,
  rejected: 'Can’t be used',
} as const;

const REASON: Record<PhotoRejection, string> = {
  unreadable: 'One photo could not be opened. Remove it and choose another.',
  too_small: 'One photo is too small to look good. Remove it and choose a larger one.',
  against_rules: 'One photo is against our rules. Remove it and choose another.',
};

/** The person's own photos, with adding, removing and choosing the main one. */
export function PhotoGrid() {
  const theme = useTheme();
  const { data, error: loadError, refetch } = usePhotos();
  const add = useAddPhotos();
  const remove = useRemovePhoto();
  const order = useOrderPhotos();
  // Three across, inside the screen's side padding.
  const width = Math.floor((useWindowDimensions().width - spacing.lg * 2 - spacing.sm * 2) / 3);
  const size = { width, height: width * 1.25 };
  const photos = data?.items ?? [];
  const error = add.error ?? remove.error ?? order.error ?? loadError;
  const busy = add.isPending || remove.isPending || order.isPending;
  const reasons = new Set(photos.flatMap((photo) => photo.rejection ?? []));

  const choose = (photo: MyPhoto, index: number) => {
    const makeMain = {
      text: 'Make main photo',
      onPress: () => {
        order.mutate([photo.id, ...photos.filter((p) => p !== photo).map((p) => p.id)]);
      },
    };
    Alert.alert(`Photo ${index + 1}`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      ...(index > 0 && photo.state !== 'rejected' ? [makeMain] : []),
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          remove.mutate(photo.id);
        },
      },
    ]);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {photos.map((photo, index) => {
          const state = STATE_LABEL[photo.state];
          return (
            <Pressable
              key={photo.id}
              accessibilityRole="button"
              accessibilityLabel={[`Photo ${index + 1}`, index === 0 && 'main photo', state]
                .filter(Boolean)
                .join(', ')}
              accessibilityHint="Opens options"
              disabled={busy}
              onPress={() => {
                choose(photo, index);
              }}
              style={[styles.tile, size, { backgroundColor: theme.cell }]}
            >
              {photo.thumbnailUrl ? (
                <Image
                  // The link changes on every load, the picture does not.
                  source={{ uri: photo.thumbnailUrl, cacheKey: photo.id }}
                  contentFit="cover"
                  style={StyleSheet.absoluteFill}
                />
              ) : photo.state === 'rejected' ? (
                <Ionicons name="alert-circle-outline" size={28} color={theme.negative} />
              ) : (
                <ActivityIndicator color={theme.text} />
              )}
              {index === 0 && photo.state !== 'rejected' && (
                <View style={[styles.main, { backgroundColor: theme.accent }]}>
                  <AppText variant="small" color="onAccent">
                    Main
                  </AppText>
                </View>
              )}
              {state && (
                <View style={[styles.state, { backgroundColor: theme.surface }]}>
                  <AppText variant="small" numberOfLines={1}>
                    {state}
                  </AppText>
                </View>
              )}
            </Pressable>
          );
        })}
        {data && photos.length < PHOTOS_MAX && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            accessibilityState={{ busy: add.isPending, disabled: busy }}
            disabled={busy}
            onPress={() => {
              add.mutate(photos.length);
            }}
            style={[styles.tile, size, styles.add, { borderColor: theme.textMuted }]}
          >
            {add.isPending ? (
              <ActivityIndicator color={theme.text} />
            ) : (
              <Ionicons name="add" size={34} color={theme.text} />
            )}
          </Pressable>
        )}
      </View>
      {[...reasons].map((reason) => (
        <AppText key={reason} variant="small" color="negative">
          {REASON[reason]}
        </AppText>
      ))}
      {error && (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {error.message}
        </AppText>
      )}
      {loadError && !data && (
        <Button kind="quiet" label="Load photos again" onPress={() => void refetch()} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    borderRadius: radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  add: { borderWidth: 1.5, borderStyle: 'dashed' },
  main: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  state: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
});
