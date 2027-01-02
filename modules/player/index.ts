import {requireNativeModule, requireNativeView} from "expo"
import type {ComponentType, Ref} from "react"
import type {ViewProps} from "react-native"

/** ExoPlayer, on the screen behind Mizly's page. What it hears has the same names as in the Windows app, so the page treats both alike. */
export type FilmPlayer = {load(url: string, start: number, audio: number, sub: number): Promise<void>, stop(): Promise<void>, set(name: string, value: number): Promise<void>}
type FilmProps = ViewProps & {ref?: Ref<FilmPlayer>, onHeard(e: {nativeEvent: {name: string, data?: unknown}}): void}
export const Film: ComponentType<FilmProps> = requireNativeView<FilmProps>("MizlyPlayer")

/** Media servers that answer on the same network. */
export const near = () => requireNativeModule<{near(): Promise<{type: string, address: string}[]>}>("MizlyPlayer").near()

/** Starts the Mizly inside this app if it isn't running, and gives the address that lets the page in. It is "" in the app that opens a Mizly elsewhere. */
export const door = () => requireNativeModule<{door(): Promise<string>}>("MizlyPlayer").door()

/** Hides or shows Android's own bars. */
export const full = (on: boolean) => requireNativeModule<{full(on: boolean): Promise<void>}>("MizlyPlayer").full(on)

/** Whether this is a pretend device on a computer, as in the test. */
export const emulated = requireNativeModule<{emulated: boolean}>("MizlyPlayer").emulated

/** How many dots wide the screen really is. */
export const dotsWide = () => requireNativeModule<{panel(): number}>("MizlyPlayer").panel()

/** What this device is called in Android's own settings. */
export const device = () => requireNativeModule<{device(): string}>("MizlyPlayer").device()
