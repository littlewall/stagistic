import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import {useEffect} from 'react';
import {useNavigate} from 'react-router-dom';

import {watchDeepLinks} from './watchDeepLinks';

export const DEEP_LINK_EVENT = 'deep-link-open';

export const useDeepLinkNavigation = (): void => {
    const navigate = useNavigate();

    useEffect(() => watchDeepLinks({
        listen: handler => listen<string>(DEEP_LINK_EVENT, event => handler(event.payload)),
        takePending: () => invoke<string | null>('desktop_take_pending_deep_link'),
    }, target => {
        void navigate(target);
    }), [navigate]);
};
