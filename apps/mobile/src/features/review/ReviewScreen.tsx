import { Text, View } from 'react-native';
import type { ReviewProps } from '../../navigation/types';

// Placeholder until the Review screen lands.
export function ReviewScreen({ route }: ReviewProps) {
  return (
    <View>
      <Text>{route.params.gameId}</Text>
    </View>
  );
}
