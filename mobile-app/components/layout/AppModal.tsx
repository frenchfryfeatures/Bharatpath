import React, { useRef } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { findNodeHandle, Modal, Platform, type ModalProps } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SystemNavigationFrame, useSystemWindowMetrics } from './SystemNavigationFrame';
import { AppToastRoot } from '@/components/feedback/AppToast';
import type { SystemBarTone } from '@/utils/systemNavigation';
import { logger } from '@/utils/logger';

const modalNavigationBar = Platform.OS === 'android'
  ? requireOptionalNativeModule<{
      applyAsync(viewTag: number, lightBackground: boolean): Promise<void>;
    }>('BharatPathModalNavigationBar')
  : null;

/** A modal owns another native window; it cannot rely on the root's inset. */
export function AppModal({ children, onShow, systemBarTone = 'light', underBar, ...props }: ModalProps & {
  systemBarTone?: SystemBarTone;
  /** It goes on behind the phone's own bar, and makes room for it itself. */
  underBar?: boolean;
}) {
  const metrics = useSystemWindowMetrics();
  const modalRef = useRef<Modal>(null);

  const handleShow: NonNullable<ModalProps['onShow']> = (event) => {
    const tag = findNodeHandle(modalRef.current);
    if (modalNavigationBar && tag !== null) {
      void modalNavigationBar.applyAsync(tag, systemBarTone === 'light').catch(error => {
        logger.warn('SystemNavigation', 'Could not style the popup navigation bar', error);
      });
    }
    onShow?.(event);
  };

  return <Modal
    {...props}
    ref={modalNavigationBar ? modalRef : undefined}
    onShow={modalNavigationBar ? handleShow : onShow}
    statusBarTranslucent={Platform.OS === 'android' ? true : props.statusBarTranslucent}
    navigationBarTranslucent={Platform.OS === 'android' ? true : props.navigationBarTranslucent}
  >
    <SafeAreaProvider initialMetrics={metrics}>
      <SystemNavigationFrame tone={systemBarTone} transparent={props.transparent} underBar={underBar}>
        {children}
        {props.visible ? <AppToastRoot /> : null}
      </SystemNavigationFrame>
    </SafeAreaProvider>
  </Modal>;
}
