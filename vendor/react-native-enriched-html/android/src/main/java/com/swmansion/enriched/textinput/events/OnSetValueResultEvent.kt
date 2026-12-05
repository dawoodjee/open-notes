package com.swmansion.enriched.textinput.events

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event

/** The answer to setValueIfText: whether the replace was applied. */
class OnSetValueResultEvent(
  surfaceId: Int,
  viewId: Int,
  private val requestId: Int,
  private val applied: Boolean,
  private val experimentalSynchronousEvents: Boolean,
) : Event<OnSetValueResultEvent>(surfaceId, viewId) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap {
    val eventData: WritableMap = Arguments.createMap()
    eventData.putInt("requestId", requestId)
    eventData.putBoolean("applied", applied)
    return eventData
  }

  override fun experimental_isSynchronous(): Boolean = experimentalSynchronousEvents

  companion object {
    const val EVENT_NAME: String = "onSetValueResult"
  }
}
