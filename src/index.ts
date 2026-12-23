import { isServer } from "@dcl/sdk/network"

import { initClient } from "src/client/index"
import { initServer } from "src/server/index"

// Starts itself on both runtimes. Imported here so its component and messages
// exist before main() installs the write guard.
import "src/scene-feedback"


// MARK: main
/**
 * Runtime switch: boots the authoritative server or the client scene.
 */
export async function main(): Promise<void> {
	if (isServer()) {
		console.log("main: initializing server")
		await initServer()
	} else {
		console.log("main: initializing client")
		await initClient()
	}
}
