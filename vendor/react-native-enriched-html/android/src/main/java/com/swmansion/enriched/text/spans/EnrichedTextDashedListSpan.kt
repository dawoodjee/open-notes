package com.swmansion.enriched.text.spans

import com.swmansion.enriched.common.EnrichedStyle
import com.swmansion.enriched.common.spans.EnrichedDashedListSpan
import com.swmansion.enriched.text.EnrichedTextStyle
import com.swmansion.enriched.text.spans.interfaces.EnrichedTextSpan

class EnrichedTextDashedListSpan(
  enrichedStyle: EnrichedStyle,
  ancestorListStyles: List<String> = emptyList(),
) : EnrichedDashedListSpan(enrichedStyle, ancestorListStyles),
  EnrichedTextSpan {
  override val dependsOnHtmlStyle = true

  override fun rebuildWithStyle(style: EnrichedTextStyle) = EnrichedTextDashedListSpan(style, ancestorListStyles)
}
