package expo.modules.kiranaqnative

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy

/**
 * Links to other phones over Bluetooth and Wi-Fi Direct, through Nearby Connections. It only moves bytes. Anyone nearby can
 * open a link, so the lane engine checks each phone's signature before it trusts a word.
 */
internal class LaneRadio(context: Context, private val onLink: (String, Boolean) -> Unit, private val onData: (String, String) -> Unit, private val onProblem: (String) -> Unit) {
  private val client: ConnectionsClient = Nearby.getConnectionsClient(context)
  private val main = Handler(Looper.getMainLooper())
  private val linked = mutableSetOf<String>()
  private val found = mutableMapOf<String, String>()
  private var name = ""
  private var service = ""
  var running = false
    private set

  private val payloads = object : PayloadCallback() {
    override fun onPayloadReceived(id: String, payload: Payload) { payload.asBytes()?.let { onData(id, String(it, Charsets.UTF_8)) } }
    override fun onPayloadTransferUpdate(id: String, update: PayloadTransferUpdate) = Unit
  }
  private val lifecycle = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(id: String, info: ConnectionInfo) { client.acceptConnection(id, payloads) }
    override fun onConnectionResult(id: String, result: ConnectionResolution) { if (result.status.isSuccess) { if (linked.add(id)) onLink(id, true) } else retry(id) }
    override fun onDisconnected(id: String) { if (linked.remove(id)) onLink(id, false); retry(id) }
  }
  private val discovery = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(id: String, info: DiscoveredEndpointInfo) {
      if (info.serviceId != service) return
      found[id] = info.endpointName
      // Both phones see each other. The lower name calls first; the other calls only if nothing happens.
      main.postDelayed({ call(id) }, if (name < info.endpointName) 0L else FALLBACK_MS)
    }
    override fun onEndpointLost(id: String) { found.remove(id) }
  }

  private fun call(id: String) { if (running && id in found && id !in linked) client.requestConnection(name, id, lifecycle).addOnFailureListener { retry(id) } }
  private fun retry(id: String) { if (running && id in found) main.postDelayed({ call(id) }, RETRY_MS + (Math.random() * RETRY_MS).toLong()) }

  fun start(serviceId: String, endpointName: String) {
    if (running) stop()
    service = serviceId; name = endpointName; running = true
    client.startAdvertising(name, service, lifecycle, AdvertisingOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build()).addOnFailureListener { onProblem("advertise: ${it.message}") }
    client.startDiscovery(service, discovery, DiscoveryOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build()).addOnFailureListener { onProblem("discover: ${it.message}") }
  }

  fun send(id: String, text: String) { if (id in linked) client.sendPayload(id, Payload.fromBytes(text.toByteArray(Charsets.UTF_8))) }

  fun stop() {
    running = false; main.removeCallbacksAndMessages(null)
    client.stopAdvertising(); client.stopDiscovery(); client.stopAllEndpoints()
    linked.clear(); found.clear()
  }

  private companion object { const val FALLBACK_MS = 8_000L; const val RETRY_MS = 3_000L }
}
