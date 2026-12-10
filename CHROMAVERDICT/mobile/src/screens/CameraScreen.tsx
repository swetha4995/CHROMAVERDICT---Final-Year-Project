import React, { useRef } from 'react';
import { Alert, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Btn, H, Screen, T } from '../components/ui';
import { useFlow } from '../flow';
import { useLiveReadings } from '../hooks/useLiveReadings';
import { ConditionsBanner, verdictOf } from '../components/ConditionsBanner';
import { C } from '../theme';

export default function CameraScreen({ navigation }: any) {
  const [perm, ask] = useCameraPermissions(); const cam = useRef<CameraView>(null); const flow = useFlow();
  const { latest, stale } = useLiveReadings();
  if (!perm) return <Screen><T>Checking camera permission…</T></Screen>;
  if (!perm.granted) return <Screen><H>Camera needed</H><T muted>The camera is only used to photograph the strip.</T><Btn label="Allow camera" onPress={ask} /></Screen>;
  const capture = () => {
    const v = verdictOf(latest, stale);
    if (!v.blocking) return void snap();
    Alert.alert(`Conditions: ${v.label}`, `${v.text}\n\nThe conditions are saved with the test and shown in the report. Capture anyway?`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Capture anyway', style: 'destructive', onPress: () => void snap() }]);
  };
  const snap = async () => {
    // quality=1 + skipProcessing: keep the original as captured. No filters, no edits.
    const p = await cam.current?.takePictureAsync({ quality: 1, skipProcessing: true, exif: true });
    if (!p) return Alert.alert('Capture failed');
    flow.setCaptureUri(p.uri); flow.setCaptureTime(new Date()); navigation.navigate('Analysis');
  };
  return (<Screen>
    <ConditionsBanner latest={latest} stale={stale} />
    <CameraView ref={cam} style={{ flex: 1, borderRadius: 16 }} facing="back" />
    <View pointerEvents="none" style={{ position: 'absolute', top: '18%', left: '36%', width: '28%', height: '55%', borderWidth: 3, borderColor: C.primary, borderRadius: 8 }} />
    <T muted style={{ textAlign: 'center', marginVertical: 8 }}>Place the strip inside the frame, upright, evenly lit, no glare. Include the reference card if you use one.</T>
    <Btn label="Capture" onPress={capture} />
  </Screen>);
}
