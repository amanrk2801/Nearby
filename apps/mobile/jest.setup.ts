import { configure } from '@testing-library/react-native';

// The default is one second, which a busy CI machine can exceed on the first render of a screen.
configure({ asyncUtilTimeout: 10_000 });
