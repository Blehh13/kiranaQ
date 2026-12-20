package expo.modules.kiranaqnative

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/** The phone's own speech recogniser. It runs on the device when Android has the language installed. Call it on the main thread. */
internal class Listener(private val context: Context, private val emit: (Map<String, Any?>) -> Unit) : RecognitionListener {
  private var engine: SpeechRecognizer? = null
  private var onDevice = false

  fun available() = mapOf("any" to SpeechRecognizer.isRecognitionAvailable(context), "onDevice" to canStayOnDevice())
  private fun canStayOnDevice() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

  fun start(language: String, offline: Boolean) {
    stop(); onDevice = offline && canStayOnDevice()
    engine = (if (onDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) SpeechRecognizer.createOnDeviceSpeechRecognizer(context) else SpeechRecognizer.createSpeechRecognizer(context)).also {
      it.setRecognitionListener(this)
      it.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, language).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, offline))
    }
  }
  fun finish() { engine?.stopListening() }
  fun stop() { engine?.destroy(); engine = null }

  private fun first(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
  override fun onPartialResults(b: Bundle?) = emit(mapOf("type" to "partial", "text" to first(b)))
  override fun onResults(b: Bundle?) { emit(mapOf("type" to "final", "text" to first(b), "confidence" to b?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)?.firstOrNull()?.toDouble(), "onDevice" to onDevice)); stop() }
  override fun onError(code: Int) {
    val why = when (code) {
      SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "nothing"
      SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network"
      SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
      12, 13 -> "language" // ERROR_LANGUAGE_NOT_SUPPORTED and ERROR_LANGUAGE_UNAVAILABLE, from Android 12
      else -> "other"
    }
    emit(mapOf("type" to "error", "reason" to why)); stop()
  }
  override fun onReadyForSpeech(params: Bundle?) = emit(mapOf("type" to "ready"))
  override fun onEndOfSpeech() = emit(mapOf("type" to "end"))
  override fun onBeginningOfSpeech() = Unit
  override fun onRmsChanged(rmsdB: Float) = Unit
  override fun onBufferReceived(buffer: ByteArray?) = Unit
  override fun onEvent(eventType: Int, params: Bundle?) = Unit
}
