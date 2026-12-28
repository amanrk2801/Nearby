import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ApiError } from '@/services/api';
import * as api from './api';
import { CodeScreen } from './code-screen';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('./api');
const signIn = jest.mocked(api.signIn);
const requestCode = jest.mocked(api.requestCode);

const PHONE = '+919876543210';
async function renderScreen(wait = 30) {
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <CodeScreen phone={PHONE} resendAfterSeconds={wait} challengeId="first" />
    </QueryClientProvider>,
  );
}
const type = (text: string) => fireEvent.changeText(screen.getByLabelText('6-digit code'), text);

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
});
afterEach(() => jest.useRealTimers());

describe('CodeScreen', () => {
  it('submits by itself at the sixth digit, ignoring other characters', async () => {
    signIn.mockResolvedValue();
    await renderScreen();
    await type('48291');
    expect(signIn).not.toHaveBeenCalled();
    await type('482 913');
    await act(() => jest.advanceTimersByTimeAsync(10));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(signIn).toHaveBeenCalledWith(PHONE, '482913', 'first');
  });

  it('explains a wrong code and clears it for another try', async () => {
    signIn.mockRejectedValue(new ApiError('OTP_INCORRECT', 'That code is not right'));
    await renderScreen();
    await type('111111');
    await act(() => jest.advanceTimersByTimeAsync(10));
    expect(screen.getByText('That code is not right')).toBeTruthy();
    expect(screen.getByLabelText('6-digit code').props.value).toBe('');
  });

  it('allows a new code only after the wait', async () => {
    requestCode.mockResolvedValue({
      resendAfterSeconds: 30,
      expiresInSeconds: 300,
      challengeId: 'second',
    });
    signIn.mockResolvedValue();
    await renderScreen(30);
    await fireEvent.press(screen.getByLabelText('Send a new code in 30s'));
    expect(requestCode).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTimeAsync(31_000));
    await fireEvent.press(screen.getByLabelText('Send a new code'));
    await act(() => jest.advanceTimersByTimeAsync(10));
    expect(requestCode).toHaveBeenCalledWith(PHONE);
    expect(screen.getByLabelText('Send a new code in 30s')).toBeTruthy();
    await type('482913');
    await act(() => jest.advanceTimersByTimeAsync(10));
    expect(signIn).toHaveBeenCalledWith(PHONE, '482913', 'second');
  });
});
