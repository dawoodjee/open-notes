package com.swmansion.enriched.textinput.spans

import com.swmansion.enriched.common.spans.EnrichedDashedListSpan
import com.swmansion.enriched.textinput.spans.interfaces.EnrichedInputSpan
import com.swmansion.enriched.textinput.styles.HtmlStyle

class EnrichedInputDashedListSpan(
  htmlStyle: HtmlStyle,
  ancestorListStyles: List<String> = emptyList(),
) : EnrichedDashedListSpan(htmlStyle, ancestorListStyles),
  EnrichedInputSpan {
  override val dependsOnHtmlStyle: Boolean = true

  override fun rebuildWithStyle(htmlStyle: HtmlStyle): EnrichedInputDashedListSpan =
    EnrichedInputDashedListSpan(htmlStyle, ancestorListStyles)
}
