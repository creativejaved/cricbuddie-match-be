import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class GeoLocationDto {
  @ApiPropertyOptional({ example: 'Point', default: 'Point' })
  @IsOptional()
  @IsString()
  type?: string = 'Point';

  @ApiProperty({
    example: [77.5946, 12.9716],
    description: '[longitude, latitude] GeoJSON coordinates',
    type: [Number],
  })
  @IsArray()
  @IsNumber({}, { each: true })
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  coordinates: [number, number]; // [longitude, latitude]
}
