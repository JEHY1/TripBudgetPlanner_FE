import type { AttractionDto, AttractionTypeDto, RegionDto } from '@/domains/trip/api'
import type { Attraction } from './types'

/** `/attractions` 응답을 화면용으로 바꾼다. 지역·유형 이름은 `/regions`, `/attraction-types`에서 찾는다. */
export function toAttraction(
  dto: AttractionDto,
  regions: readonly RegionDto[],
  attractionTypes: readonly AttractionTypeDto[],
): Attraction {
  return {
    id: dto.id,
    regionId: dto.regionId,
    region: regions.find((region) => region.id === dto.regionId)?.name ?? null,
    typeId: dto.typeId,
    type: attractionTypes.find((item) => item.id === dto.typeId)?.name ?? null,
    name: dto.name,
    description: dto.description,
    image: dto.imageUrl,
    address: dto.address,
  }
}
