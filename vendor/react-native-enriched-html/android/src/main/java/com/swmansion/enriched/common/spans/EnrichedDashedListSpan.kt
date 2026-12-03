package com.swmansion.enriched.common.spans

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.Layout
import android.text.Spanned
import android.text.TextPaint
import android.text.style.LeadingMarginSpan
import android.text.style.MetricAffectingSpan
import com.swmansion.enriched.common.EnrichedStyle
import com.swmansion.enriched.common.ListIndentUtils
import com.swmansion.enriched.common.spans.interfaces.EnrichedListSpan
import com.swmansion.enriched.textinput.spans.EnrichedSpans

// Vendored: Apple Notes' "Dashed List", stored as <ul data-type="dash">.
//
// Deliberately NOT a subclass of EnrichedUnorderedListSpan, though it mirrors
// it line for line: the editor finds list items with getSpans(clazz), which
// returns subclasses too, so a subclass would also count as a bulleted item
// everywhere the code asks for one. Same indent and colour as the bullet; the
// marker is a bar 1.5x the bullet's width, ending where the bullet ends.
open class EnrichedDashedListSpan(
  private val enrichedStyle: EnrichedStyle,
  override var ancestorListStyles: List<String> = emptyList(),
) : MetricAffectingSpan(),
  LeadingMarginSpan,
  EnrichedListSpan {
  override val listStyle: String = EnrichedSpans.DASHED_LIST

  override fun updateMeasureState(p0: TextPaint) {
    // Do nothing, but inform layout that this span affects text metrics
  }

  override fun updateDrawState(p0: TextPaint?) {
    // Do nothing, but inform layout that this span affects text metrics
  }

  private fun ancestorsIndent(): Int = ListIndentUtils.ancestorsIndent(ancestorListStyles, enrichedStyle)

  override fun getLeadingMargin(p0: Boolean): Int = ancestorsIndent() + levelIndent(enrichedStyle)

  override fun drawLeadingMargin(
    canvas: Canvas,
    paint: Paint,
    x: Int,
    dir: Int,
    top: Int,
    baseline: Int,
    bottom: Int,
    text: CharSequence,
    start: Int,
    end: Int,
    first: Boolean,
    layout: Layout?,
  ) {
    val spannedText = text as Spanned

    if (spannedText.getSpanStart(this) == start) {
      val style = paint.style
      val oldColor = paint.color
      paint.color = enrichedStyle.ulBulletColor
      paint.style = Paint.Style.FILL

      val bulletSize = enrichedStyle.ulBulletSize.toFloat()
      val width = bulletSize * 1.5f
      // bulletSize is already in pixels; never thinner than 2px.
      val height = maxOf(bulletSize * 0.2f, 2f)
      val fm = paint.fontMetricsInt
      val yCenter = baseline + (fm.ascent + fm.descent) / 2f
      // The bullet's right edge, measured the way EnrichedUnorderedListSpan
      // places its circle.
      val right = x + dir * bulletSize + enrichedStyle.ulMarginLeft + ancestorsIndent()
      val rect = RectF(right - width, yCenter - height / 2f, right, yCenter + height / 2f)

      canvas.drawRoundRect(rect, height / 2f, height / 2f, paint)

      paint.color = oldColor
      paint.style = style
    }
  }

  companion object {
    fun levelIndent(enrichedStyle: EnrichedStyle): Int = EnrichedUnorderedListSpan.levelIndent(enrichedStyle)
  }
}
