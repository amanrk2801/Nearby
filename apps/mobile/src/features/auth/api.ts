import { otpRequestedSchema, tokensSchema } from '@nearby/contracts';
import { Platform } from 'react-native';
import { publicRequest, startSession } from '@/services/api';

export function requestCode(phone: string) {
  return publicRequest('/v1/auth/otp/request', {
    method: 'POST',
    body: { phone },
    response: otpRequestedSchema,
  });
}

export async function signIn(phone: string, code: string): Promise<void> {
  const tokens = await publicRequest('/v1/auth/otp/verify', {
    method: 'POST',
    body: { phone, code, deviceLabel: Platform.OS === 'ios' ? 'iPhone' : 'Android phone' },
    response: tokensSchema,
  });
  await startSession(tokens);
}
