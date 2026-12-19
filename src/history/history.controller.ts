import { Controller, Get, Query } from '@nestjs/common';

import { HistoryService } from './history.service';
import { HistoryQueryDto } from './dto/history-query.dto';

@Controller()
export class HistoryController {
  constructor(
    private readonly historyService: HistoryService,
  ) {}

  // GET /history
  @Get('history')
  getAllHistory(@Query() query: HistoryQueryDto) {
    return this.historyService.getAllHistory(query);
  }

  // GET /findHistory?search=...
  @Get('findHistory')
  filterHistory(@Query('search') search: string) {
    return this.historyService.filterHistory(search);
  }
}