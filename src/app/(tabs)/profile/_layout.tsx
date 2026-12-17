import { Stack } from 'expo-router';

export const unstable_settings = {
  initialRouteName: 'index',
};

export default function ProfileStackLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="details" />
      <Stack.Screen name="my-shifts" />
      <Stack.Screen name="my-approved-jobs" />
      <Stack.Screen name="account-settings" />
    </Stack>
  );
}
