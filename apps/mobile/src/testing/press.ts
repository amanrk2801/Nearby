import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/**
 * Presses a button as soon as it can be pressed. A busy button already has its label but ignores
 * touches, so pressing it when it appears works only on a fast computer.
 */
export async function press(label: string | RegExp): Promise<void> {
  await waitFor(() => {
    expect(screen.getByLabelText(label)).toBeEnabled();
  });
  await fireEvent.press(screen.getByLabelText(label));
}
