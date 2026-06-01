import type { IActionResult } from "./interfaces/IActionResult";

export class ActionResult<Type> implements IActionResult<Type> {
    
    public Success: boolean;
    public Message: string;
    public ResponseObject: Type;
    
    constructor(success: boolean, message: string, responseObject: Type) {
        this.Success = success;
        this.Message = message;
        this.ResponseObject = responseObject;
    }
}