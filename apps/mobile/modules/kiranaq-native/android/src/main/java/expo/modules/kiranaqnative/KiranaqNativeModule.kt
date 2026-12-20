package expo.modules.kiranaqnative

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What JavaScript cannot do by itself: hardware keys, links to nearby phones, and the phone's speech recogniser. */
class KiranaqNativeModule : Module() {
  private val context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val vault by lazy { KeyVault(context) }
  private val radio by lazy { LaneRadio(context, { id, up -> sendEvent("onLink", mapOf("id" to id, "up" to up)) }, { id, text -> sendEvent("onData", mapOf("id" to id, "text" to text)) }, { sendEvent("onRadioProblem", mapOf("message" to it)) }) }
  private val listener by lazy { Listener(context) { sendEvent("onSpeech", it) } }

  override fun definition() = ModuleDefinition {
    Name("KiranaqNative")
    Events("onLink", "onData", "onRadioProblem", "onBeat", "onSpeech")

    AsyncFunction("ensureKey") { alias: String -> vault.ensure(alias) }
    AsyncFunction("sign") { alias: String, message: String -> vault.sign(alias, message) }
    AsyncFunction("removeKey") { alias: String -> vault.remove(alias) }

    AsyncFunction("startRadio") { serviceId: String, name: String ->
      radio.start(serviceId, name)
      LaneService.onBeat = { sendEvent("onBeat", emptyMap<String, Any>()) }
      LaneService.start(context)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stopRadio") { radio.stop(); LaneService.onBeat = null; LaneService.stop(context) }.runOnQueue(Queues.MAIN)
    AsyncFunction("send") { id: String, text: String -> radio.send(id, text) }.runOnQueue(Queues.MAIN)

    Function("speechAvailable") { listener.available() }
    AsyncFunction("startListening") { language: String, offline: Boolean -> listener.start(language, offline) }.runOnQueue(Queues.MAIN)
    AsyncFunction("finishListening") { listener.finish() }.runOnQueue(Queues.MAIN)
    AsyncFunction("cancelListening") { listener.stop() }.runOnQueue(Queues.MAIN)

    OnDestroy { if (radio.running) radio.stop(); LaneService.onBeat = null; LaneService.stop(context); listener.stop() }
  }
}
