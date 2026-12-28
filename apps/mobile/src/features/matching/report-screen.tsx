import { REPORT_DETAILS_MAX, type ReportReason } from '@nearby/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { Page } from '@/components/page';
import { TextField } from '@/components/text-field';
import { spacing, useTheme } from '@/theme';
import { useReport } from './api';

const REASONS: readonly { value: ReportReason; label: string }[] = [
  { value: 'harassment', label: 'Rude or harassing' },
  { value: 'threat_or_violence', label: 'Threats or violence' },
  { value: 'intimate_imagery', label: 'Intimate photos' },
  { value: 'underage', label: 'Looks under 18' },
  { value: 'impersonation', label: 'Pretending to be someone' },
  { value: 'spam_or_scam', label: 'Spam or asking for money' },
  { value: 'offline_behaviour', label: 'Something that happened in person' },
  { value: 'other', label: 'Something else' },
];

export function ReportScreen({ userId, name }: { userId: string; name: string }) {
  const theme = useTheme();
  const router = useRouter();
  const [reason, setReason] = useState<ReportReason>();
  const [details, setDetails] = useState('');
  const [block, setBlock] = useState(true);
  const report = useReport();

  if (report.isSuccess) {
    return (
      <Page
        title="Thank you"
        action={
          <Button
            label="Done"
            onPress={() => {
              // A blocked person's profile must not be underneath.
              if (block) router.dismissTo('/nearby');
              else router.back();
            }}
          />
        }
      >
        <AppText>
          Our team will look at your report. {name} is not told about it
          {block ? ', and you won’t see each other again' : ''}.
        </AppText>
        <AppText color="textMuted">If you are in danger now, call 112.</AppText>
      </Page>
    );
  }
  return (
    <Page
      title={`Report ${name}`}
      error={report.error}
      action={
        <Button
          label="Send report"
          disabled={!reason}
          busy={report.isPending}
          onPress={() => {
            if (reason) report.mutate({ userId, reason, details, block });
          }}
        />
      }
    >
      <AppText color="textMuted">If you are in danger now, call 112.</AppText>
      <Choice label="What’s wrong?" options={REASONS} value={reason} onChange={setReason} />
      <TextField
        label="Tell us more (optional)"
        hint="We also receive their profile and your recent messages with each other"
        maxLength={REPORT_DETAILS_MAX}
        multiline
        onChangeText={setDetails}
        value={details}
      />
      <View style={styles.switch}>
        <AppText style={styles.fill}>Also block {name}</AppText>
        <Switch
          accessibilityLabel={`Also block ${name}`}
          onValueChange={setBlock}
          thumbColor={theme.surface}
          trackColor={{ true: theme.positive, false: theme.textMuted }}
          value={block}
        />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  switch: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  fill: { flex: 1 },
});
