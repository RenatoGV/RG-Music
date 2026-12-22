import { useLogTrackPlayerState } from '@/hooks/useLogTrackerPlayerState';
import { useSetupTrackPlayer } from '@/hooks/useSetupTrackPlayer';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, TransitionPresets } from 'expo-router/js-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { colors } from '@/constants/tokens';
import { useLibraryStore } from '@/store/library';
import { usePlaylistStore } from '@/store/playlist';
import SplashScreenView from './splashScreen';
import { getPlaybackState } from '@/helpers/track-player-compat';
import * as SplashScreen from 'expo-splash-screen';
import { configureNotificationChannel, requestNotificationPermission } from '@/helpers/notifications';
import { useLyricStore } from '@/store/lyrics';
import { restorePlaybackSession } from '@/services/playbackSessionService';
import { loadPersistedAppData } from '@/services/appDataService';
import { Platform } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import { Entypo, FontAwesome, FontAwesome6, Ionicons, MaterialIcons } from '@expo/vector-icons';
import * as Font from 'expo-font';
import FastImage from 'react-native-fast-image';
import { getYouTubePlaylistUrl, getYouTubeVideoId, subscribeToSharedMusic } from '@/services/musicDownloadService';
import { showToast } from '@/helpers/toast';
import TrackPlayer from '@/helpers/track-player-compat';
import { playbackService } from '@/constants/playbackService';

// package.json entra por expo-router/entry, así que index.js no se evalúa.
// Registrar aquí garantiza que la sesión se instala tanto en el arranque UI
// como cuando Expo Router carga el bundle para el runtime headless.
TrackPlayer.registerPlaybackService(() => {
	return playbackService()
})

const CustomStack = Stack

void SplashScreen.preventAutoHideAsync().catch(() => {})

const App = () => {
	const notificationsStarted = useRef(false)
	const { setTracks } = useLibraryStore()
	const { setPlaylists } = usePlaylistStore()
	const [appReady, setAppReady] = useState(false)
	const [iconFontsReady, setIconFontsReady] = useState(false)
	const [animationFinished, setAnimationFinished] = useState(false)
	const [skipAnimation, setSkipAnimation] = useState(false)

	useEffect(() => {
		void SplashScreen.hideAsync().catch(() => {})
	}, [])

	useEffect(() => {
		let mounted = true
		void Promise.all([
			Entypo.loadFont(),
			FontAwesome.loadFont(),
			Font.loadAsync(FontAwesome6.font),
			Ionicons.loadFont(),
			MaterialIcons.loadFont(),
		]).catch((error) => {
			console.warn('No se pudieron cargar algunas fuentes de iconos', error)
		}).finally(() => {
			if (mounted) setIconFontsReady(true)
		})
		return () => { mounted = false }
	}, [])

	const handleTrackPlayerLoaded = useCallback(async (isPlayerReady: boolean) => {
		try {
			let hasActivePlayback = false
			if (isPlayerReady) {
				try {
					const playbackState = getPlaybackState()
					hasActivePlayback = playbackState.state !== 'none'
				} catch (error) {
					console.error('Error checking playback state', error)
				}
			}
			setSkipAnimation(hasActivePlayback)

			const { tracks, playlists } = loadPersistedAppData()

			setTracks(tracks)
			setPlaylists(playlists)

			const startupArtworkTracks = [...(tracks ?? [])]
				.filter((track) => track.rating === 1 && Boolean(track.artwork))
				.sort((a, b) => a.title.localeCompare(b.title))
				.slice(0, 8)
			if (startupArtworkTracks.length > 0) {
				void FastImage.preload(startupArtworkTracks.map((track) => ({
					uri: track.artwork!,
					priority: 'high',
				}))).catch((error) => console.warn('No se pudieron precargar las portadas', error))
			}

			if (isPlayerReady) {
				try {
					await restorePlaybackSession()
				} catch (e) {
					console.error('Error restoring playback', e)
				}
			}
		} catch (error) {
			console.error('Error loading app data', error)
		} finally {
			setAppReady(true)
		}
	}, [setPlaylists, setTracks])

	const showApp = appReady && iconFontsReady && (skipAnimation || animationFinished)

	useEffect(() => {
		if(!showApp || notificationsStarted.current) return

		notificationsStarted.current = true;

		void (async () => {
			try {
				await configureNotificationChannel()
				await requestNotificationPermission()
			} catch (error) {
				console.error('Error configuring notifications', error)
			}
		})()
	}, [showApp])

	useSetupTrackPlayer({
		onLoad: handleTrackPlayerLoaded,
	})
	
	useLogTrackPlayerState()

	return(
		<SafeAreaProvider>
			{
				!showApp ? (
						<SplashScreenView onFinish={() => setAnimationFinished(true)} />
					)
				:	<GestureHandlerRootView style={{flex: 1}}>
						<RootNavigation />
						<StatusBar style='light' />
					</GestureHandlerRootView>
			}
		</SafeAreaProvider>
	)
}

const RootNavigation = () => {
	const { showLyrics } = useLyricStore()
	const { top } = useSafeAreaInsets()
	const router = useRouter()
	const routerRef = useRef(router)
	routerRef.current = router
	const navigationReady = Boolean(useRootNavigationState()?.key)
	const shareSequence = useRef(0)

	useEffect(() => {
		if (Platform.OS !== 'android' || !navigationReady) return
		return subscribeToSharedMusic((text) => {
			const playlistUrl = getYouTubePlaylistUrl(text)
			if (playlistUrl) {
				routerRef.current.navigate({ pathname: '/(tabs)/download', params: { playlistUrl, share: String(++shareSequence.current) } })
				return
			}
			const videoId = getYouTubeVideoId(text)
			if (!videoId) {
				showToast('Comparte un enlace de una canción o un video de YouTube.')
				return
			}
			routerRef.current.navigate({ pathname: '/(tabs)/download', params: { videoId, share: String(++shareSequence.current) } })
		})
	}, [navigationReady])
	
	return (
		<CustomStack>
			<CustomStack.Screen name='(tabs)' options={{headerShown: false}} />
			<CustomStack.Screen name='player' options={{
				...TransitionPresets.ModalSlideFromBottomIOS,
				gestureEnabled: Platform.OS === 'ios' || !showLyrics,
				gestureResponseDistance: Platform.OS === 'ios' && showLyrics ? top + 48 : undefined,
				presentation: Platform.OS === 'android' ? 'transparentModal' : 'card',
				animationDuration: 400,
				headerShown: false,
			}} />
			<CustomStack.Screen name='(modals)/addToPlaylist' options={{
				...TransitionPresets.ModalSlideFromBottomIOS,
				presentation: 'modal',
				headerStyle: {
					backgroundColor: colors.background
				},
				headerTitle: 'Agregar a Playlist',
				headerTitleStyle: {
					color: colors.primary
				},
				gestureEnabled: false,
				headerTintColor: colors.primary
			}} />
			<CustomStack.Screen name='(modals)/addTracksToPlaylist' options={{
				...TransitionPresets.ModalSlideFromBottomIOS,
				presentation: 'modal',
				headerStyle: {
					backgroundColor: colors.background
				},
				headerTitle: 'Agregar Canciones',
				headerTitleStyle: {
					color: colors.primary
				},
				gestureEnabled: false,
				headerTintColor: colors.primary
			}} />
			<CustomStack.Screen name='notification.click' options={{ headerShown: false }} />
		</CustomStack>
	)
}

export default App
